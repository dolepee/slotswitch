import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("static practice and proof navigation points to the current deployment, not a particular realm version", () => {
  for (const path of ["public/booth-rescue/index.html", "public/booth-rescue-proof.html", "public/clinic-4-proof/index.html"]) {
    const html = read(path);
    assert.equal([...html.matchAll(/href="\/new">Create clinic/g)].length, 2, path);
    assert.equal([...html.matchAll(/href="\/transfers\/current">Transfers/g)].length, 2, path);
    assert.doesNotMatch(html, /href="\/v[2345]\/(?:new|transfers)"/, path);
  }
});

const luminance = hex => {
  const linear = hex.match(/../g).map(channel => {
    const x = Number.parseInt(channel, 16) / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
};

test("confirmed and approved small text meets WCAG AA contrast on the confirmation fill", () => {
  const css = read("src/style.css");
  const rules = [
    [".tag.confirmed, .changed .tag", /\.tag\.confirmed,\s*\.changed \.tag\s*\{([^}]+)\}/],
    [".approve-list .checked", /\.approve-list \.checked\s*\{([^}]+)\}/],
  ];
  for (const [label, selector] of rules) {
    const values = css.match(selector)?.[1] ?? "";
    const foreground = values.match(/(?:^|;)\s*color:\s*#([0-9a-f]{6})(?:;|\s|$)/i)?.[1];
    const background = values.match(/(?:^|;)\s*background:\s*#([0-9a-f]{6})(?:;|\s|$)/i)?.[1];
    assert.ok(foreground && background, label);
    const [lower, upper] = [luminance(foreground), luminance(background)].sort((a, b) => a - b);
    assert.ok((upper + 0.05) / (lower + 0.05) >= 4.5, label);
  }
});

test("ExchangeMap pairs dark team ink with pale fills and pale team text with dark surfaces", () => {
  const css = read("src/style.css");
  const theme = read("public/slot-unified.css");
  const declaration = (text, property) => text?.match(new RegExp(property + ":\\s*#([0-9a-f]{6})", "i"))?.[1];
  const darkCard = declaration(theme.match(/:root:root\s*\{([^}]+)\}/)?.[1], "--paper");
  assert.ok(darkCard);
  const ratio = (first, second) => {
    const [low, high] = [luminance(first), luminance(second)].sort((a, b) => a - b);
    return (high + 0.05) / (low + 0.05);
  };
  for (const team of ["A", "B", "C"]) {
    const palette = css.match(new RegExp("\\.team-" + team + "\\s*\\{([^}]+)\\}"))?.[1];
    const ink = declaration(palette, "--team-ink");
    const tint = declaration(palette, "--team-tint");
    assert.ok(ink && tint, team);
    assert.ok(ratio(ink, tint) >= 4.5, "selected and hovered Team " + team);
    assert.ok(ratio(darkCard, tint) >= 4.5, "unselected Team " + team);
  }
  assert.match(css, /\.route-stop\.route-selected\s+\s*:is\(time, small, strong\)\s*\{\s*color:\s*var\(--team-ink\)/);
  assert.match(css, /\.route-filter:hover\s*\{\s*background:\s*var\(--team-tint\);\s*color:\s*var\(--team-ink\)/);
  assert.match(css, /\.route-filter\[aria-pressed=true\]\s*\{\s*background:\s*var\(--team-ink\);\s*color:\s*var\(--team-tint\)/);
});
