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
KINDS = ("character", "enemy", "equipment", "skill_effect")
EXTENSIONS = {"png": ".png", "webp": ".webp", "jpeg": ".jpg"}


class GenerationError(Exception):
    pass


def safe_name(value: str) -> str:
    value = re.sub(r"[^a-zA-Z0-9_-]+", "-", value.strip()).strip("-_").lower()
    if not value:
        raise GenerationError("名前は英数字、ハイフン、アンダースコアを含めて指定してください")
    return value[:80]


def load_prompt(kind: str, description: str) -> str:
    template_path = PROMPTS_DIR / f"{kind}.txt"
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
    parser = argparse.ArgumentParser(description="OpenAI Images API でゲーム素材を生成します")
    parser.add_argument("kind", choices=KINDS, help="character / enemy / equipment / skill_effect")
    parser.add_argument("name", help="保存名（拡張子なし）")
    parser.add_argument("description", help="素材の説明。プロンプトテンプレートに挿入されます")
    parser.add_argument("--output-dir", type=Path, default=DEFAULT_OUTPUT,
                        help=f"保存先 (default: {DEFAULT_OUTPUT})")
    parser.add_argument("--model", default=os.getenv("OPENAI_IMAGE_MODEL", "gpt-image-2.5-flare"))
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
        LOG.info("Generating kind=%s name=%s model=%s size=%s quality=%s", args.kind, name, args.model, args.size, args.quality)
        image, request_id = request_image(prompt, args.model, args.size, args.quality,
                                          args.output_format, args.background, args.timeout)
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
            "model": args.model,
            "size": args.size,
            "quality": args.quality,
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
