# kstack agent-loop patch

`asset-service.patch` teaches kstack's agent loop to publish captures here. It adds an `asset-service` choice to the loop's PR media setting (`LOOP.md` step 6 and `GOAL.template.md`), a decision record and the version bump. It was made on kstack `64c36f9`.

Apply it in a kstack checkout, on a new branch:

```bash
git am /path/to/exhibit/integrations/kstack/asset-service.patch
```

```bash
scripts/validate.sh
```

If main has moved past agent-loop 0.15.75, the version lines conflict: take main's and bump them again.

Then name the service in a goal's `GOAL.md`, and put the token in the agent's environment under the name you give:

```
- PR media: asset-service https://exhibit.example.com ASSET_TOKEN
```

kstack's PR template needs no change. Captures go in its "Screenshots and recordings" section.
