import Gen

/-!
`lake exe roundtrip` prints the generated data as canonical JSON (D5).
CI diffs this against `tools/extract/independent.js`; any difference fails the build.
The format must match `independent.js` byte for byte.
-/

/-- JSON string literal. The generated values are ASCII without control characters. -/
def jsonStr (s : String) : String :=
  "\"" ++ (s.replace "\\" "\\\\").replace "\"" "\\\"" ++ "\""

def manifestJson : String :=
  let counts := Gen.Manifest.counts.map fun (k, n) => s!"[{jsonStr k},{n}]"
  "{\"commit\":" ++ jsonStr Gen.Manifest.commit ++ ",\"counts\":[" ++ ",".intercalate counts ++ "]}"

def main : IO Unit :=
  IO.println manifestJson
