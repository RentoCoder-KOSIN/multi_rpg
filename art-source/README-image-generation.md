# Game image generation

The game asset batch pipeline uses Hugging Face ZeroGPU and the public
`black-forest-labs/FLUX.1-schnell` Gradio Space. The batch runner explicitly
selects Hugging Face and has no paid fallback. The legacy OpenAI option in the
single-image script is not used by this pipeline.

## Hugging Face ZeroGPU

The Space exposes `/infer` through Gradio. The existing generator checks
authenticated ZeroGPU quota before generation and refuses to send a request if
the quota cannot be read or fewer than 60 GPU-seconds remain. The public Space
can change or become unavailable. See [ZeroGPU quota rules](https://huggingface.co/docs/hub/spaces-zerogpu),
[Spaces API guide](https://huggingface.co/docs/hub/en/spaces-api-endpoints),
and the [FLUX.1-schnell model card](https://huggingface.co/black-forest-labs/FLUX.1-schnell).

Install dependencies and set the token only in the environment. Never put it
in a command, source file, prompt, log, or commit:

```powershell
python -m pip install gradio_client huggingface_hub pillow
$env:HF_TOKEN = 'your-token'
```

## Data-driven batch pipeline

`batch_generate.py` extracts only actual game data from the client skill, job,
and item registries and server enemy data. Current inventory is 412 records:
175 skills, 29 regular enemies, 7 bosses, 34 job characters, 133 equipment,
and 34 other items. The batch runner preserves the existing `manifest.json`
JSON array schema and adds prompt, state, dimensions, model, path, and errors.
It defaults to one ZeroGPU request per invocation and stores logs in
`art-source/batch_generate.log`.

```powershell
python art-source/batch_generate.py --dry-run
python art-source/batch_generate.py --category skill_effect --id fireball --limit 1
python art-source/batch_generate.py --category enemy --limit 1
python art-source/batch_generate.py --category boss --limit 1
python art-source/batch_generate.py --category equipment --limit 1
python art-source/batch_generate.py --resume --limit 1
python art-source/batch_generate.py --failed-only --limit 1
```

`--dry-run` prints the full inventory without using quota. Existing files are
skipped. Use a higher `--limit` only when intentionally processing more requests.
`--resume` selects pending work and `--failed-only` retries failed records.
The model is asked for transparent backgrounds, but FLUX does not guarantee
alpha transparency. PNG integrity and dimensions are validated; inspect alpha
before compositing assets in gameplay.

`openai_image_generator.py` retains its historical filename, but its CLI now
only permits the Hugging Face backend to prevent accidental paid fallback.
