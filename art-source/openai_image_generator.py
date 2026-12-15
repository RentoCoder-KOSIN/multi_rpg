#!/usr/bin/env python3
"""Generate game art with the OpenAI Images API.

The API key is read only from OPENAI_API_KEY. Prompts live in prompts/*.txt.
"""

from __future__ import annotations

import argparse
import base64
import json
import logging
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path


ROOT = Path(__file__).resolve().parent
PROMPTS_DIR = ROOT / "prompts"
DEFAULT_OUTPUT = ROOT.parent / "client" / "assets" / "generated"
LOG = logging.getLogger("openai_image_generator")
KINDS = ("character", "enemy", "boss", "equipment", "item", "skill_effect")
EXTENSIONS = {"png": ".png", "webp": ".webp", "jpeg": ".jpg"}


class GenerationError(Exception):
    pass


HF_SPACE = "black-forest-labs/FLUX.1-schnell"


def request_huggingface_image(prompt: str, timeout: int, width: int = 1024,
                              height: int = 1024, steps: int = 4,
                              space_id: str = HF_SPACE) -> tuple[bytes, str]:
    """Call the public Gradio ZeroGPU Space without exposing credentials."""
    # Read from the environment inherited by this exact process. Never log the
    # token, its length, a prefix, or any other credential-derived value.
    token = os.getenv("HF_TOKEN", "").strip()
    LOG.info(
        "Hugging Face auth diagnostics: HF_TOKEN_present=%s python=%s pid=%d",
        bool(token), sys.executable, os.getpid(),
    )
    if not token:
        raise GenerationError(
            "HF_TOKEN is not present in this process environment. Set it in the same "
            "PowerShell session that launches this script (or pass that session's "
            "environment to the child process); the value is never logged."
        )
    try:
        from gradio_client import Client
    except ImportError as exc:
        raise GenerationError("Missing dependency gradio_client. Install with: python -m pip install gradio_client") from exc
    try:
        # Require a quota check with a safety buffer so a call cannot cross
        # into paid over-quota credits on accounts that support them.
        from huggingface_hub import HfApi
        quota = HfApi(token=token).get_zero_gpu_quota()
        remaining = float(quota.remaining)
        if remaining < 60:
            raise GenerationError(
                f"ZeroGPU free quota is too low ({remaining:.0f}s remains; require 60s safety buffer). No request sent."
            )
    except GenerationError:
        raise
    except Exception as exc:
        detail = str(exc).replace(token, "[redacted]")
        raise GenerationError(
            "Could not verify ZeroGPU quota safely; no generation request sent. "
            "Use an HF_TOKEN with billing usage read permission, or check quota using `hf spaces zero-gpu quota`. "
            + detail[:500]
        ) from None
    try:
        client = Client(space_id, token=token, verbose=False)
        job = client.submit(
            prompt=prompt, seed=0, randomize_seed=True, width=width,
            height=height, num_inference_steps=steps, api_name="/infer",
        )
        result = job.result(timeout=timeout)
    except Exception as exc:
        # Scrub token in case a third-party exception includes request headers.
        detail = str(exc).replace(token, "[redacted]")
        lowered = detail.lower()
        if "401" in lowered or "403" in lowered or "unauthorized" in lowered:
            reason = "Hugging Face authentication/access failed"
        elif "queue" in lowered or "rank" in lowered or "pending" in lowered or "timeout" in lowered or "timed out" in lowered:
            reason = "ZeroGPU queue is busy or timed out"
        elif "sleep" in lowered or "paused" in lowered or "503" in lowered:
            reason = "Space is stopped, sleeping, or temporarily unavailable"
        elif "api_name" in lowered or "endpoint" in lowered or "parameter" in lowered:
            reason = "Gradio API schema changed; inspect the Space Use via API page"
        elif "quota" in lowered or "gpu" in lowered:
            reason = "ZeroGPU quota unavailable or exhausted; no paid retry was attempted"
        else:
            reason = "Hugging Face image generation failed"
        raise GenerationError(f"{reason}: {detail[:1000]}") from None

    # Current Space returns (image, seed); Gradio image values may be a filepath
    # or a dict containing filepath/path. Validate the returned image before save.
    image_value = result[0] if isinstance(result, (tuple, list)) else result
    if isinstance(image_value, dict):
        image_value = image_value.get("path") or image_value.get("filepath")
    if not isinstance(image_value, (str, os.PathLike)):
        raise GenerationError("Gradio API schema changed or returned no image file")
    image_path = Path(image_value)
    try:
        raw = image_path.read_bytes()
    except OSError as exc:
        raise GenerationError(f"Could not read generated image from Gradio result: {exc}") from exc
    if not raw:
        raise GenerationError("Space returned an empty image")
    return raw, space_id


def as_png(data: bytes) -> bytes:
    """Ensure a Gradio image payload is actually PNG (not just named .png)."""
    try:
        from PIL import Image
        from io import BytesIO
        source = Image.open(BytesIO(data))
        output = BytesIO()
        source.save(output, format="PNG")
        return output.getvalue()
    except ImportError as exc:
        if data.startswith(b"\x89PNG\r\n\x1a\n"):
            return data
        raise GenerationError("Pillow is required to convert the returned image to PNG") from exc
    except Exception as exc:
        raise GenerationError(f"Generated image could not be decoded/converted to PNG: {exc}") from exc


def safe_name(value: str) -> str:
    value = re.sub(r"[^a-zA-Z0-9_-]+", "-", value.strip()).strip("-_").lower()
    if not value:
        raise GenerationError("名前は英数字、ハイフン、アンダースコアを含めて指定してください")
    return value[:80]


def load_prompt(kind: str, description: str) -> str:
    template_kind = "enemy" if kind == "boss" else "equipment" if kind == "item" else kind
    template_path = PROMPTS_DIR / f"{template_kind}.txt"
    try:
        template = template_path.read_text(encoding="utf-8")
    except OSError as exc:
        raise GenerationError(f"プロンプトファイルを読めません: {template_path} ({exc})") from exc
    prompt = template.replace("{{description}}", description.strip())
    if "{{description}}" in prompt or not description.strip():
        raise GenerationError("素材の説明を指定してください")
    return prompt


def request_image(prompt: str, model: str, size: str, quality: str,
                  output_format: str, background: str, timeout: int) -> tuple[bytes, str | None]:
    api_key = os.environ.get("OPENAI_API_KEY", "").strip()
    if not api_key:
        raise GenerationError("OPENAI_API_KEY が設定されていません。Linux で export OPENAI_API_KEY='…' を実行してください")

    payload = {
        "model": model,
        "prompt": prompt,
        "size": size,
        "quality": quality,
        "output_format": output_format,
        "background": background,
        "n": 1,
    }
    request = urllib.request.Request(
        "https://api.openai.com/v1/images/generations",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            body = json.loads(response.read())
            request_id = response.headers.get("x-request-id")
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        try:
            error = json.loads(raw).get("error", {})
            code = error.get("code") or error.get("type") or "unknown"
            message = error.get("message") or raw[:1000]
        except json.JSONDecodeError:
            code, message = "unknown", raw[:1000]
        if exc.code == 401:
            reason = "API キーが無効、または認証されていません"
        elif exc.code == 403:
            reason = "プロジェクトにモデル利用権限がありません（組織認証が必要な場合があります）"
        elif exc.code == 429:
            reason = "レート制限または API 利用枠・請求上限に達しています"
        else:
            reason = f"HTTP {exc.code}"
        raise GenerationError(f"{reason} [{code}]: {message}; request_id={exc.headers.get('x-request-id')}") from exc
    except urllib.error.URLError as exc:
        raise GenerationError(f"OpenAI API へ接続できません: {exc.reason}") from exc
    except TimeoutError as exc:
        raise GenerationError(f"API タイムアウト（{timeout}秒）") from exc
    except (json.JSONDecodeError, OSError) as exc:
        raise GenerationError(f"API 応答を読み取れません: {exc}") from exc

    try:
        encoded = body["data"][0]["b64_json"]
        image = base64.b64decode(encoded, validate=True)
    except (KeyError, IndexError, TypeError, ValueError) as exc:
        raise GenerationError("API が画像データ（data[0].b64_json）を返しませんでした") from exc
    if not image:
        raise GenerationError("API が空の画像データを返しました")
    return image, request_id


def main() -> int:
    parser = argparse.ArgumentParser(description="Hugging Face ZeroGPU でゲーム素材を生成します")
    parser.add_argument("kind", choices=KINDS, help="character / enemy / equipment / skill_effect")
    parser.add_argument("name", help="保存名（拡張子なし）")
    parser.add_argument("description", help="素材の説明。プロンプトテンプレートに挿入されます")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT,
                        help=f"保存先 (default: {DEFAULT_OUTPUT})")
    parser.add_argument("--model", default=os.getenv("OPENAI_IMAGE_MODEL", "gpt-image-2.5-flare"), help="Legacy option; unused by Hugging Face")
    parser.add_argument("--backend", choices=("huggingface",), default="huggingface")
    parser.add_argument("--hf-space", default=HF_SPACE, help="Gradio Space ID (default: %(default)s)")
    parser.add_argument("--size", default="1024x1024")
    parser.add_argument("--quality", choices=("low", "medium", "high", "xhigh", "max", "auto"), default="medium")
    parser.add_argument("--format", dest="output_format", choices=tuple(EXTENSIONS), default="png")
    parser.add_argument("--background", choices=("transparent", "opaque", "auto"), default="transparent")
    parser.add_argument("--timeout", type=int, default=180)
    args = parser.parse_args()

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    try:
        name = safe_name(args.name)
        prompt = load_prompt(args.kind, args.description)
        LOG.info("Generating kind=%s name=%s backend=%s", args.kind, name, args.backend)
        if args.backend == "huggingface":
            LOG.info(
                "Runtime diagnostics: python=%s pid=%d HF_TOKEN_present=%s",
                sys.executable, os.getpid(), bool(os.getenv("HF_TOKEN", "").strip()),
            )
        if args.backend == "huggingface":
            if args.output_format != "png":
                raise GenerationError("Hugging Face backend saves PNG only; use the default --format png")
            image, request_id = request_huggingface_image(prompt, args.timeout, space_id=args.hf_space)
            image = as_png(image)
            model_name = f"{args.hf_space} (ZeroGPU)"
        else:
            image, request_id = request_image(prompt, args.model, args.size, args.quality,
                                               args.output_format, args.background, args.timeout)
            model_name = args.model
        args.output_dir.mkdir(parents=True, exist_ok=True)
        image_path = args.output_dir / args.kind / f"{name}{EXTENSIONS[args.output_format]}"
        image_path.parent.mkdir(parents=True, exist_ok=True)
        image_path.write_bytes(image)
        relative = image_path.as_posix()
        if image_path.is_relative_to(ROOT.parent):
            relative = image_path.relative_to(ROOT.parent).as_posix()
        manifest_path = args.output_dir / "manifest.json"
        entries = []
        if manifest_path.exists():
            try:
                entries = json.loads(manifest_path.read_text(encoding="utf-8"))
            except (json.JSONDecodeError, OSError):
                LOG.warning("既存 manifest.json を読み取れないため、新規作成します")
        entries.append({
            "kind": args.kind,
            "name": name,
            "path": relative,
            "format": args.output_format,
            "model": model_name,
            "size": "1024x1024" if args.backend == "huggingface" else args.size,
            "quality": "4 steps" if args.backend == "huggingface" else args.quality,
            "backend": args.backend,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "request_id": request_id,
        })
        manifest_path.write_text(json.dumps(entries, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        LOG.info("Saved image=%s bytes=%d request_id=%s manifest=%s", image_path, len(image), request_id or "unavailable", manifest_path)
        print(image_path)
        return 0
    except GenerationError as exc:
        LOG.error("Generation failed: %s", exc)
        return 1
    except OSError as exc:
        LOG.error("Cannot save generated asset: %s", exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())
