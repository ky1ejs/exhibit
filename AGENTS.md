# Working in this repo

A small public-read upload service. `README.md` has the API and the commands, `docs/operating.md` the deployment.

- Run `npm run check` before you push. It is what CI runs.
- `api/openapi.yaml` is the contract. Change it first, run `npm run generate`, then write the code. Never edit `src/*.gen.*`.
- Never log or record a token, a file name, an object key or a URL. An asset's URL is all it takes to read it. This includes error messages from R2.
- Published URLs live in pull requests forever. Never change the `a/<id>.<ext>` path, the keys or the canonical extensions.
- Never deploy, issue or revoke a token, or touch a remote bucket unless the owner asks for that action.
- Fixtures and captures are synthetic, always.
- Settled choices are in `docs/decisions/`. Read its index and open the records your change touches.
- Pull request descriptions follow `.github/pull_request_template.md`.
- Never edit the gate workflows `review-gate.yml` and `pr-events.yml`, or `.github/scripts/review-gate.cjs`; the owner changes them. They decide whether a pull request may merge.
- A change to a limit, header, error or command changes the document that states it, in the same commit.
