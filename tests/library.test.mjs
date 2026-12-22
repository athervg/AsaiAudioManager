import test from "node:test";
import assert from "node:assert/strict";
import {
  infer,
  inside,
  matches,
  similarFilters,
  folderState,
  toggleFolder,
  upgradeTags,
  normalizeTags,
  effectiveTags,
} from "../src/library.ts";

test("similar search includes custom tags, key, scale and nearby tempos", () => {
  const sample = {
    name: "synth_125.5bpm_Ebmin.wav",
    type: "Loop",
    categories: ["Synth", "Airy"],
    ...parseKey("synth_125.5bpm_Ebmin.wav"),
    bpm: 125.5,
  };
  const filters = similarFilters(sample);
  assert.deepEqual(filters, {
    tags: ["Loop", "Synth", "Airy"],
    notes: ["D# / Eb"],
    modes: ["Minor"],
    tempo: [120.5, 130.5],
  });
  const { tags, notes, modes, tempo } = filters;
  const match = (s) => matches(s, "", [], tags, notes, modes, tempo);
  assert.ok(match(sample));
  for (const bpm of [120.5, 125, 130.5]) assert.ok(match({ ...sample, bpm }));
  for (const bpm of [120, 131, undefined])
    assert.ok(!match({ ...sample, bpm }));
  assert.ok(!match({ ...sample, root: "D" }));
  assert.ok(!match({ ...sample, scale: "Major" }));
});

test("similar search leaves missing metadata unrestricted", () => {
  const hit = { type: "One-shot", categories: ["Kick"] };
  assert.deepEqual(similarFilters(hit), {
    tags: ["One-shot", "Kick"],
    notes: [],
    modes: [],
    tempo: undefined,
  });
  const noteOnly = similarFilters({ ...hit, ...parseKey("Kick_F.wav") });
  assert.deepEqual(noteOnly.notes, ["F"]);
  assert.deepEqual(noteOnly.modes, []);
});

test("specific filename and nearby folder clues take priority", () => {
  assert.deepEqual(infer("Pack/Drum Loops/Hi-Hats/ch_03.wav"), {
    type: "Loop",
    categories: ["Hi-hat"],
  });
  assert.deepEqual(infer("Pack/Loops/one_shot_Growl_C.wav"), {
    type: "One-shot",
    categories: ["Growl"],
  });
  assert.deepEqual(infer("Pack\\One Shots\\Guitars\\Acoustic.flac"), {
    type: "One-shot",
    categories: ["Guitar"],
  });
});
test("duration supplies weak evidence only when labels are absent", () => {
  assert.equal(infer("drum_loop_90.wav", 0.3).type, "Loop");
  assert.equal(infer("FX_128.wav", 3.75).type, "Loop");
  assert.equal(infer("snare_02.ogg", 1).type, "One-shot");
  assert.equal(infer("sample.mp3", 4).type, "Unclassified");
  assert.equal(infer("Bass/808_07.wav", 5).type, "Unclassified");
});
test("folders match full components and filter groups intersect", () => {
  assert.equal(inside("/Music/Packs2", "/Music/Packs"), false);
  assert.equal(inside("C:\\Packs\\One", "C:\\Packs"), true);
  const s = {
    name: "SNR_Dry.wav",
    folder: "/Audio/Drums",
    type: "One-shot",
    categories: ["Snare"],
  };
  assert.ok(
    matches(
      s,
      "dry",
      [{ path: "/Audio", include: true }],
      ["Kick", "Snare", "One-shot"],
    ),
  );
  assert.ok(!matches(s, "dry", [], ["Snare", "Loop"]));
  assert.ok(!matches(s, "wet", [], []));
});

test("checking parents cascades and preserves only independent selections", () => {
  let f = toggleFolder("/Audio", []);
  assert.equal(folderState("/Audio/Drums/Kick", f), true);
  f = toggleFolder("/Audio/Drums", f);
  assert.equal(folderState("/Audio", f), "mixed");
  assert.equal(folderState("/Audio/Drums/Kick", f), false);
  assert.equal(folderState("/Audio/Bass", f), true);
  f = toggleFolder("/Audio/Drums/Kick", f);
  assert.equal(folderState("/Audio/Drums", f), "mixed");
  assert.equal(folderState("/Audio/Drums/Kick/Raw", f), true);
  assert.equal(folderState("/Audio/Drums/Clap", f), false);
  f = toggleFolder("/Other", f);
  f = toggleFolder("/Audio", f);
  assert.equal(folderState("/Audio", f), true);
  f = toggleFolder("/Audio", f);
  assert.deepEqual(f, [{ path: "/Other", include: true }]);
});
test("specific and derived tags filter without widening similar searches", () => {
  const s = {
    name: "guitar_snare.wav",
    folder: "/Drums",
    ...infer("/Drums/guitar_snare.wav", 0.2),
  };
  assert.deepEqual(s.categories, ["Snare", "Guitar"]);
  assert.ok(matches(s, "", [], ["Drums", "One-shot"]));
  assert.ok(matches(s, "", [], ["Guitar"]));
  assert.ok(!matches(s, "", [], ["Drums", "Loop"]));
  assert.ok(
    !matches({ ...s, categories: ["Kick"] }, "", [], [s.type, ...s.categories]),
  );
  assert.deepEqual(effectiveTags(["Snare", "Clap"]), [
    "Snare",
    "Clap",
    "Drums",
  ]);
  assert.deepEqual(infer("Bass/Loops/Synth_Growl.wav").categories, [
    "Growl",
    "Synth",
    "Bass",
  ]);
});
test("custom tags, previous overrides and fallback", () => {
  assert.deepEqual(upgradeTags({ type: "Loop", category: "Snare" }), {
    type: "Loop",
    categories: ["Snare"],
  });
  assert.deepEqual(normalizeTags(["Other", "Airy", "Airy"]), ["Airy"]);
  assert.deepEqual(normalizeTags([]), ["Other"]);
  assert.ok(
    matches(
      { name: "a.wav", categories: ["Airy"], type: "Loop" },
      "",
      [],
      ["Airy", "Loop"],
    ),
  );
});
test("collection titles and mixed folders do not pollute a specific sound", () => {
  assert.deepEqual(
    infer(
      "Splice/sounds/packs/Saints - Vocal Trap/Drum_&_Percussion_One_Shots/Kicks/PMSA_kick_13.wav",
    ),
    { type: "One-shot", categories: ["Kick"] },
  );
  assert.deepEqual(
    infer(
      "Splice/sounds/packs/Future Bass/Future_Bass/Drum_Hits/Snare_808clap.wav",
    ).categories,
    ["808", "Snare", "Clap"],
  );
  assert.deepEqual(infer("Brass___Woodwinds/TFR_brass_C.wav").categories, [
    "Brass",
  ]);
});

import { parseKey, keyLabel } from "../src/library.ts";
test("key aliases, shorthand, standalone notes and transposition", () => {
  for (const file of [
    "loop_Eb minor.wav",
    "Ebmin.flac",
    "Eb_m_90.wav",
    "keys_D#min_110.wav",
    "VOX_E♭_Minor.ogg",
    "D♯m.mp3",
  ]) {
    assert.equal(parseKey(file).root, "D# / Eb", file);
    assert.equal(parseKey(file).scale, "Minor", file);
  }
  assert.equal(keyLabel(parseKey("Piano_AbMaj.wav")), "Ab Major");
  assert.equal(keyLabel(parseKey("chord_C#major.wav"), -2), "B Major");
  assert.equal(keyLabel(parseKey("Am_90.wav"), 3), "C Minor");
  assert.equal(keyLabel(parseKey("Kick_F#.wav")), "F#");
  assert.equal(parseKey("kick_Bb.wav").scale, undefined);
  assert.equal(parseKey("FX_BMinor_C.wav").root, "B");
  assert.deepEqual(parseKey("ambient_Ample_808.wav"), {});
  assert.deepEqual(parseKey("fb_hat_tamb.wav"), {});
  assert.equal(keyLabel(parseKey("Bass_C#3.wav")), "C#");
});
test("key and scale intersect with type and tags", () => {
  const file = {
    name: "kick_D#m.wav",
    type: "One-shot",
    categories: ["Kick"],
    ...parseKey("kick_D#m.wav"),
  };
  assert.ok(
    matches(file, "", [], ["One-shot", "Drums"], ["D# / Eb"], ["Minor"]),
  );
  assert.ok(!matches(file, "", [], [], ["D# / Eb"], ["Major"]));
  assert.ok(!matches(file, "", [], [], ["D"], ["Minor"]));
  assert.ok(matches(file, "", [], [], [], ["Minor"]));
  assert.ok(
    matches({ ...file, scale: undefined }, "", [], [], ["D# / Eb"], []),
  );
  assert.ok(
    !matches({ ...file, scale: undefined }, "", [], [], [], ["Major", "Minor"]),
  );
});
test("folder shortcut selects direct siblings only and clears normally", () => {
  const rules = [{ path: "/Packs/A", include: true, exact: true }];
  assert.equal(folderState("/Packs", rules), "mixed");
  assert.equal(folderState("/Packs/A", rules), true);
  assert.equal(folderState("/Packs/A/Nested", rules), false);
  assert.equal(folderState("/Packs/AB", rules), false);
  assert.deepEqual(toggleFolder("/Packs/A", rules), []);
  const all = toggleFolder("/Packs", rules);
  assert.equal(folderState("/Packs/A/Nested", all), true);
});

import {
  detectBpm,
  tempoMatches,
  moveBound,
  tempoLimits,
  similarTempo,
} from "../src/library.ts";
test("tempo labels take priority and support prefix, suffix, folders and decimals", () => {
  assert.equal(detectBpm("128 BPM/loop_90bpm.wav"), 90);
  assert.equal(detectBpm("Bpm97_A_NeverEnough_Keys.wav"), 97);
  assert.equal(detectBpm("Pack\\125.5 BPM\\piano.wav"), 125.5);
  assert.equal(infer("loop_120_dry_120.wav").bpm, 120);
  assert.equal(infer("Drum Loops/beat_107.wav").bpm, 107);
  assert.equal(infer("FX_128.wav", 3.75).bpm, 128);
  assert.equal(infer("one_shot_fx_128_f_minor.wav", 1, true).bpm, 128);
});
test("distinguish tempo from IDs and Origin Sound prefixes", () => {
  const parsed = infer(
    "Origin_Sound_-_RNB/Music_Loops/OS_RS_110_Am_Let_Go_Piano.wav",
    17.4545,
    true,
  );
  assert.equal(parsed.type, "Loop");
  assert.equal(parsed.bpm, 110);
  for (const name of [
    "OS_TD_182_Snare.wav",
    "U80DK_354_Shake.wav",
    "808_kick_01.wav",
    "Loop_Kit_120.wav",
    "loop_v120.wav",
  ]) {
    assert.equal(infer(name, 0.28).bpm, undefined, name);
  }
});
test("inclusive BPM ranges, exact selections and existing filters intersect", () => {
  assert.ok(tempoMatches(128, [128, 128]));
  assert.ok(!tempoMatches(129, [128, 128]));
  assert.ok(tempoMatches(125.5, [120, 130]));
  assert.ok(!tempoMatches(undefined, [120, 130]));
  assert.ok(tempoMatches(undefined, undefined));
  const sample = {
    name: "loop_120_Cm.wav",
    type: "Loop",
    categories: ["Piano"],
    root: "C",
    scale: "Minor",
    bpm: 120,
  };
  assert.ok(matches(sample, "", [], ["Loop"], ["C"], ["Minor"], [110, 120]));
  assert.ok(!matches(sample, "", [], ["Loop"], ["C"], ["Minor"], [121, 130]));
});

test("tempo handles can meet but cannot cross or leave the track", () => {
  const limits = tempoLimits([{ bpm: 52 }, { bpm: 235 }, {}]);
  assert.deepEqual(limits, [40, 240]);
  assert.deepEqual(moveBound([120, 130], 0, 140, limits), [130, 130]);
  assert.deepEqual(moveBound([120, 130], 1, 110, limits), [120, 120]);
  assert.deepEqual(moveBound([120, 130], 0, 10, limits), [40, 130]);
  assert.deepEqual(moveBound([120, 130], 1, 250, limits), [120, 240]);
  assert.deepEqual(similarTempo(128), [123, 133]);
  assert.deepEqual(similarTempo(30), [30, 35]);
  assert.deepEqual(similarTempo(400), [395, 400]);
});
