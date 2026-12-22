import test from "node:test";
import assert from "node:assert/strict";
import { categories } from "../src/library.ts";
import { themes, categoryTone } from "../src/palette.ts";

test("each palette distinguishes built-in categories in both modes", () => {
  for (const theme of themes) {
    for (const mode of ["Light", "Dark"]) {
      const tones = categories.map((name) => categoryTone(theme, mode, name));
      assert.equal(new Set(tones).size, categories.length, theme + " " + mode);
      for (const tone of tones) {
        assert.match(tone, /^oklch\(\d+% [\d.]+ \d+\)$/);
        if (theme === "Mono") assert.match(tone, / 0 0\)$/);
      }
    }
  }
});
test("color changes with appearance and stays stable for custom tags", () => {
  for (const theme of themes) {
    assert.notEqual(
      categoryTone(theme, "Light", "Kick"),
      categoryTone(theme, "Dark", "Kick"),
    );
    assert.equal(
      categoryTone(theme, "Light", "Airy"),
      categoryTone(theme, "Light", "airy"),
    );
  }
  assert.equal(
    new Set(themes.map((theme) => categoryTone(theme, "Light", "Kick"))).size,
    themes.length,
  );
});
