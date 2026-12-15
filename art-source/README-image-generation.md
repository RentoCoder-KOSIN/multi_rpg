# OpenAI game image generator

This tool uses the OpenAI Images API (`POST /v1/images/generations`) and the
GPT Image model `gpt-image-2.5-flare` by default. The API key is read from the
Linux environment variable `OPENAI_API_KEY`; it is never stored in this repo.
Prompt templates are editable files in `art-source/prompts/`.

```sh
export OPENAI_API_KEY='your-api-key'
python3 art-source/openai_image_generator.py character hero \
  'a young wind mage with a teal cloak and a wooden staff'
```

Kinds: `character`, `enemy`, `equipment`, `skill_effect`. Results default to
`client/assets/generated/<kind>/<name>.png`, ready for Phaser's
`scene.load.image(key, 'assets/generated/<kind>/<name>.png')`. A JSON
`manifest.json` alongside the generated folders records filenames, formats,
model settings, timestamps, and request IDs for import tooling.

Use `--output-dir` to choose another assets folder, `--format png|webp|jpeg`,
`--size`, `--quality`, and `--background`. PNG with a transparent background
is the default for game sprites. Set `OPENAI_IMAGE_MODEL` to override the model.
The generator uses only Python's standard library.

Failures are written to stderr and the process exits nonzero. HTTP errors
include actionable summaries for authentication (401), permission or model
verification (403), rate or quota limits (429), API error codes, and request
IDs. Do not retry quota or prompt errors automatically; check API billing,
project access, organization verification, or adjust the prompt as indicated.
