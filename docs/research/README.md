# Research probes

Historical pre-verification scripts used to survey `vendor/creator-docs` before designing the
extractors and Lean checks:

- `probe.js`: inventories engine API YAML files, page Markdown files, inline references, links,
  code blocks and OpenAPI documents at the pinned commit.
- `nav.js`: inspects navigation YAML structures under `content/common/navigation/`.
- `probe-output-a98a0b1.json`: saved output from running `probe.js` at commit `a98a0b134b52`.

These files are kept for historical reference and are not part of the verified pipeline or CI.
