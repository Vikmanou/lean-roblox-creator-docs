# Attribution

## Roblox/creator-docs

This project checks the documentation in
[Roblox/creator-docs](https://github.com/Roblox/creator-docs), © Roblox Corporation.

- The documentation is licensed under the
  [Creative Commons Attribution 4.0 International License](https://creativecommons.org/licenses/by/4.0/)
  (CC-BY-4.0).
- The code samples are licensed under the [MIT License](https://opensource.org/license/mit).

The repository is included as an unmodified git submodule, `vendor/creator-docs`, at the
commit named in `CreatorDocs/Source.lean`. Its own `LICENSE` and `LICENSE-CODE` files apply to
everything in that directory.

Material derived from it:

- `Gen/` holds facts extracted from the pinned commit as Lean data: API, page, file and
  operation names, paths, line numbers, numeric values, and short quotes from the policy pages.
- `report/`, `FINDINGS.md`, `findings/`, `docs/VERIFICATION.md`, `docs/CORRECTIONS.md` and `verify/notes/` quote
  names, paths, references and short passages from the documentation to identify each finding.
- `CreatorDocs/Models/` contains Lean models of rules stated on the policy pages, with
  their numbers and short quotes of the sentences they formalize. A model is this project's
  reading of a page, not Roblox's.
- `spec/` lists names and values that the documentation defines, such as front-matter keys,
  OpenAPI versions and the subjects of the fact rules.

Changes: the material is extracted and reformatted (interned, sharded, encoded as Lean terms or
tables). Nothing is altered in the documentation itself. A finding reports what the pinned files
say, and it is no statement by Roblox.

## Trademarks

Roblox is a trademark of Roblox Corporation. This project is not affiliated with, endorsed by
or sponsored by Roblox Corporation.

## Dependencies

- [Lean 4](https://github.com/leanprover/lean4) (Apache-2.0), core library only.
- npm packages, locked in each `package-lock.json`: [`js-yaml`](https://github.com/nodeca/js-yaml)
  (MIT) and its dependency `argparse` (Python-2.0) in `tools/extract` and `docs/research`;
  [`yaml`](https://github.com/eemeli/yaml) (ISC) in `tools/independent` and `verify`.
  They are installed by `npm ci` and are not part of this repository.
