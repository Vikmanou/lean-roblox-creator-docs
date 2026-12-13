/-!
# Pinned upstream commit

The `vendor/creator-docs` commit every result in this project is tied to.
Bumping it is a deliberate act: update the submodule, regenerate `Gen` and `Results`, and re-run CI.
-/
namespace CreatorDocs

/-- Commit of `vendor/creator-docs` that all checks are run against. -/
def pinnedCommit : String := "a98a0b134b52249fe64ec156ec6fe849253f5fc7"

end CreatorDocs
