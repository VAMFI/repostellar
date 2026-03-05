# Publish RepoStellar to VAMFI GitHub Org

## 1) Verify local state

```bash
cd /Users/amba/repostellar
git status
```

## 2) Ensure default branch is `main`

```bash
git branch -M main
```

## 3) Add VAMFI org remote

```bash
git remote add origin git@github.com:vamfi/repostellar.git
# or HTTPS
# git remote add origin https://github.com/vamfi/repostellar.git
```

## 4) Push initial history

```bash
git push -u origin main
```

## 5) Create first release tag

```bash
git tag -a v0.1.0 -m "RepoStellar initial open-source release"
git push origin v0.1.0
```

## 6) Repository settings checklist

- Enable Issues and Discussions
- Set default branch to `main`
- Add branch protection rules for `main`
- Add repository topics: `git`, `visualization`, `developer-tools`, `local-first`, `opensource`
- Add social preview image from `docs/screenshots/`
