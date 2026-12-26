# Changesets

Every pull request that changes a published package adds a changeset:

```bash
pnpm changeset
```

Pick the packages, the bump type (patch, minor, major), and write a one-line summary for the changelog. Commit the generated `.changeset/*.md` file with the change.

Packages version independently. See [docs/RELEASING.md](../docs/RELEASING.md) for how changesets become npm releases.
