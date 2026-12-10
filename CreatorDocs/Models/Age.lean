/-!
# R7: Age brackets and age-gated features

Transcribed from `production/publishing/kids-and-select.md` and
`production/promotion/content-ratings.md` (account types), and the pages that gate a feature by
age. Every page's age for these subjects is compared with this model (`ageValue`).
-/
namespace CreatorDocs.Models.Age

/-! ## Account types -/

/-- Roblox Kids: "Ages 5–8". -/
def kidsMin : Nat := 5
def kidsMax : Nat := 8
/-- Roblox Select: "Ages 9–15". -/
def selectMin : Nat := 9
def selectMax : Nat := 15
/-- Roblox: "Ages 16+ and Trusted Friends". -/
def standardMin : Nat := 16
/-- Restricted content: "age-verified Roblox users ages 18+". -/
def restrictedMin : Nat := 18

inductive AccountType where
  | kids | select | standard
  deriving DecidableEq, Repr

/-- The account type of an age (none below Roblox Kids). -/
def accountType (age : Nat) : Option AccountType :=
  if age < kidsMin then none else if age ≤ kidsMax then some .kids
  else if age ≤ selectMax then some .select else some .standard

/-- The brackets are contiguous and ordered, so every age from 5 has exactly one account type, and
restricted content is within the standard bracket. -/
theorem brackets_contiguous : kidsMin ≤ kidsMax ∧ kidsMax + 1 = selectMin ∧ selectMin ≤ selectMax ∧
    selectMax + 1 = standardMin ∧ standardMin ≤ restrictedMin := by decide

theorem accountType_total (age : Nat) (h : kidsMin ≤ age) : (accountType age).isSome = true := by
  unfold accountType
  simp only [show ¬ age < kidsMin from Nat.not_lt.2 h, ite_false]
  split <;> (try split) <;> rfl

theorem accountType_restricted (age : Nat) (h : restrictedMin ≤ age) : accountType age = some .standard := by
  unfold accountType kidsMin kidsMax selectMax
  unfold restrictedMin at h
  simp only [show ¬ age < 5 by omega, show ¬ age ≤ 8 by omega, show ¬ age ≤ 15 by omega, ite_false]

/-! ## Age-gated features -/

inductive Gate where
  | socialHangout | freeFormCreation | sensitiveIssue | mediaSharing
  | unplayableGambling | crossExperience | voiceChat | notifications | socialMediaLinks
  deriving DecidableEq, Repr

/-- The minimum age each page states for the feature. -/
def Gate.age : Gate → Nat
  | .socialHangout | .freeFormCreation | .sensitiveIssue | .mediaSharing => 16
  | .unplayableGambling | .crossExperience | .voiceChat | .notifications => 13
  | .socialMediaLinks => 16

def socialHangoutAge : Nat := Gate.socialHangout.age
def freeFormCreationAge : Nat := Gate.freeFormCreation.age
def sensitiveIssueAge : Nat := Gate.sensitiveIssue.age
def mediaSharingAge : Nat := Gate.mediaSharing.age
def unplayableGamblingAge : Nat := Gate.unplayableGambling.age
def crossExperienceAge : Nat := Gate.crossExperience.age
def voiceChatAge : Nat := Gate.voiceChat.age
def notificationsAge : Nat := Gate.notifications.age
def socialMediaLinksAge : Nat := Gate.socialMediaLinks.age

/-- Every gate, the data of the R7 conjecture check. -/
def records : List Gate :=
  [.socialHangout, .freeFormCreation, .sensitiveIssue, .mediaSharing, .unplayableGambling,
   .crossExperience, .voiceChat, .notifications, .socialMediaLinks]
def all : List Gate := records

/-- The ages where an account type or restricted content begins. -/
def boundaries : List Nat := [kidsMin, selectMin, standardMin, restrictedMin]

end CreatorDocs.Models.Age
