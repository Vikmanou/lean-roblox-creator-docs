import CreatorDocs.Source
import Gen

/-!
The generated data must come from the pinned commit. If someone regenerates `Gen`
from a different checkout without bumping `pinnedCommit`, this stops the build.
-/
namespace CreatorDocs

theorem gen_matches_pin : Gen.Manifest.commit = pinnedCommit := by decide +kernel

end CreatorDocs
