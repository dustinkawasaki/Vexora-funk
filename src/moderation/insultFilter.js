const TERMS = {
  green: [
    "arschloch", "arschloecher", "vollidiot", "idiot", "dummkopf", "dummkoepfe", "trottel", "depp",
    "bastard", "arschgeige", "versager", "wichser", "mistkerl", "dumpfbacke",
    "schwachkopf", "vollpfosten", "armleuchter", "dreckskerl", "hirnlos", "doedel"
  ],
  medium: [
    "spinner", "hirni", "pfeife", "lappen", "loser", "blödmann",
    "flachzange", "widerling", "asshole", "dumbass", "moron", "jerk",
    "heini", "honk", "pappnase", "niete", "blödian", "stinkstiefel", "schnarchnase", "fiesling", "flasche"
  ],
  red: [
    "clown", "noob", "opfer", "dumm", "doof", "trash", "stupid", "lauch", "freak", "loser", "dummy", "fool"
  ]
};

function normalize(value) {
  return String(value || "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[0]/g, "o").replace(/[1]/g, "i").replace(/[3]/g, "e")
    .replace(/[4@]/g, "a").replace(/[5$]/g, "s").replace(/[7]/g, "t")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesTerm(message, term) {
  const normalizedTerm = normalize(term);
  if (!normalizedTerm) return false;
  const words = normalizedTerm.split(/\s+/).filter(Boolean);
  if (!words.length) return false;
  const spaced = words.map(word => [...word].map(escapeRegExp).join("[\\s._*\\-]*")).join("\\s+");
  return new RegExp("(^|[^a-z0-9])" + spaced + "(?:e|en|er|ern|es|s|n|isch|ische|ischen|ischer|isches)?($|[^a-z0-9])", "i").test(message);
}

export function classifyInsult(content, options = {}) {
  const level = ["green", "medium", "red"].includes(options.level) ? options.level : "medium";
  const terms = [...TERMS.green];
  if (level === "medium" || level === "red") terms.push(...TERMS.medium);
  if (level === "red") terms.push(...TERMS.red);
  const custom = Array.isArray(options.customTerms)
    ? options.customTerms
    : String(options.customTerms || "").split(",");
  for (const term of custom.slice(0, 30)) {
    const clean = String(term || "").trim().slice(0, 40);
    if (clean.length >= 2) terms.push(clean);
  }
  const normalized = normalize(content).slice(0, 2400);
  const matches = [...new Set(terms.filter(term => matchesTerm(normalized, term)).map(term => String(term).trim().slice(0, 40)))];
  return { unsafe: matches.length > 0, categories: matches.length ? ["S1"] : [], matches, mode: "local" };
}
