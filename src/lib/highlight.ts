/**
 * Render-time, zero-dependency syntax highlighter.
 */

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

type Spec = { cls: string; pattern: string };

const ALIASES: Record<string, string> = {
  js: "js", javascript: "js", ts: "js", typescript: "js", jsx: "js", tsx: "js",
  bash: "bash", sh: "bash", shell: "bash", zsh: "bash",
  json: "json", css: "css", sql: "sql",
  yaml: "yaml", yml: "yaml",
  python: "python", py: "python",
  html: "html", xml: "html",
};

function normalizeLang(lang?: string): string | null {
  if (!lang) return null;
  const key = lang.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(ALIASES, key) ? (ALIASES[key] ?? null) : null;
}

const JS_KEYWORDS = "const|let|var|function|return|if|else|for|while|do|switch|case|break|continue|new|class|extends|import|export|from|default|try|catch|finally|throw|async|await|typeof|instanceof|in|of|null|undefined|true|false|this|super";
const BASH_KEYWORDS = "if|then|else|elif|fi|for|do|done|while|case|esac|in|function|return|local|export|readonly|declare|unset|echo|printf|exit|source|alias";
const SQL_KEYWORDS = "select|insert|into|values|update|set|delete|from|where|and|or|not|null|is|join|inner|left|right|full|outer|on|group|by|order|asc|desc|limit|offset|having|as|distinct|create|table|drop|alter|add|column|primary|key|foreign|references|index|unique|constraint|default|auto_increment|varchar|int|integer|text|boolean|date|timestamp|union|all|exists|between|like|in|case|when|then|else|end|with|count|sum|avg|min|max";
const PY_KEYWORDS = "def|class|if|elif|else|for|while|try|except|finally|with|as|import|from|return|yield|lambda|and|or|not|in|is|True|False|None|pass|break|continue|raise|global|nonlocal|async|await";
const YAML_KEYWORDS = "true|false|null|yes|no|on|off";

const SPECS: Record<string, { specs: Spec[]; flags: string }> = {
  js: { flags: "gm", specs: [
    { cls: "tok-cmt", pattern: "\\/\\*[\\s\\S]*?\\*\\/" },
    { cls: "tok-cmt", pattern: "\\/\\/[^\\n]*" },
    { cls: "tok-str", pattern: "`(?:\\\\.|[^`\\\\])*`" },
    { cls: "tok-str", pattern: "\"(?:\\\\.|[^\"\\\\])*\"" },
    { cls: "tok-str", pattern: "'(?:\\\\.|[^'\\\\])*'" },
    { cls: "tok-num", pattern: "\\b\\d+(?:\\.\\d+)?\\b" },
    { cls: "tok-kw", pattern: "\\b(?:" + JS_KEYWORDS + ")\\b" },
    { cls: "tok-fn", pattern: "\\b[a-zA-Z_$][\\w$]*(?=\\s*\\()" },
  ]},
  bash: { flags: "gm", specs: [
    { cls: "tok-cmt", pattern: "#[^\\n]*" },
    { cls: "tok-str", pattern: "\"(?:\\\\.|[^\"\\\\])*\"" },
    { cls: "tok-str", pattern: "'(?:\\\\.|[^'\\\\])*'" },
    { cls: "tok-num", pattern: "\\b\\d+\\b" },
    { cls: "tok-kw", pattern: "\\b(?:" + BASH_KEYWORDS + ")\\b" },
    { cls: "tok-fn", pattern: "\\b[a-zA-Z_][\\w-]*(?=\\s*\\()" },
  ]},
  json: { flags: "gm", specs: [
    { cls: "tok-str", pattern: "\"(?:\\\\.|[^\"\\\\])*\"" },
    { cls: "tok-num", pattern: "\\b-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?\\b" },
    { cls: "tok-kw", pattern: "\\b(?:true|false|null)\\b" },
  ]},
  css: { flags: "gm", specs: [
    { cls: "tok-cmt", pattern: "\\/\\*[\\s\\S]*?\\*\\/" },
    { cls: "tok-str", pattern: "\"(?:\\\\.|[^\"\\\\])*\"" },
    { cls: "tok-str", pattern: "'(?:\\\\.|[^'\\\\])*'" },
    { cls: "tok-num", pattern: "\\b\\d+(?:\\.\\d+)?(?:px|em|rem|%|vh|vw|vmin|vmax|s|ms|deg|rad)?\\b" },
    { cls: "tok-fn", pattern: "\\b[a-zA-Z_-][\\w-]*(?=\\s*\\()" },
  ]},
  sql: { flags: "gim", specs: [
    { cls: "tok-cmt", pattern: "--[^\\n]*" },
    { cls: "tok-cmt", pattern: "\\/\\*[\\s\\S]*?\\*\\/" },
    { cls: "tok-str", pattern: "'(?:''|[^'])*'" },
    { cls: "tok-str", pattern: "\"(?:\\\\.|[^\"\\\\])*\"" },
    { cls: "tok-num", pattern: "\\b\\d+(?:\\.\\d+)?\\b" },
    { cls: "tok-kw", pattern: "\\b(?:" + SQL_KEYWORDS + ")\\b" },
    { cls: "tok-fn", pattern: "\\b[a-zA-Z_][\\w]*(?=\\s*\\()" },
  ]},
  yaml: { flags: "gm", specs: [
    { cls: "tok-cmt", pattern: "#[^\\n]*" },
    { cls: "tok-str", pattern: "\"(?:\\\\.|[^\"\\\\])*\"" },
    { cls: "tok-str", pattern: "'(?:\\\\.|[^'\\\\])*'" },
    { cls: "tok-num", pattern: "\\b-?\\d+(?:\\.\\d+)?\\b" },
    { cls: "tok-kw", pattern: "\\b(?:" + YAML_KEYWORDS + ")\\b" },
  ]},
  python: { flags: "gm", specs: [
    { cls: "tok-cmt", pattern: "#[^\\n]*" },
    { cls: "tok-str", pattern: "\"\"\"[\\s\\S]*?\"\"\"" },
    { cls: "tok-str", pattern: "'''[\\s\\S]*?'''" },
    { cls: "tok-str", pattern: "\"(?:\\\\.|[^\"\\\\])*\"" },
    { cls: "tok-str", pattern: "'(?:\\\\.|[^'\\\\])*'" },
    { cls: "tok-num", pattern: "\\b\\d+(?:\\.\\d+)?\\b" },
    { cls: "tok-kw", pattern: "\\b(?:" + PY_KEYWORDS + ")\\b" },
    { cls: "tok-fn", pattern: "\\b[a-zA-Z_][\\w]*(?=\\s*\\()" },
  ]},
  html: { flags: "gm", specs: [
    { cls: "tok-cmt", pattern: "<!--[\\s\\S]*?-->" },
    { cls: "tok-str", pattern: "\"(?:\\\\.|[^\"\\\\])*\"" },
    { cls: "tok-str", pattern: "'(?:\\\\.|[^'\\\\])*'" },
  ]},
};

function buildRegex(specs: Spec[], flags: string): RegExp {
  const source = specs.map((s) => "(" + s.pattern + ")").join("|");
  return new RegExp(source, flags.includes("g") ? flags : flags + "g");
}

export function highlightCode(code: string, lang?: string): string {
  const canonical = normalizeLang(lang);
  if (!canonical) return escapeHtml(code);
  const entry = SPECS[canonical];
  if (!entry) return escapeHtml(code);
  const { specs, flags } = entry;
  const re = buildRegex(specs, flags);
  let out = "";
  let last = 0;
  let m: RegExpExecArray | null;
  re.lastIndex = 0;
  while ((m = re.exec(code)) !== null) {
    if (m.index > last) out += escapeHtml(code.slice(last, m.index));
    let gi = -1;
    for (let i = 0; i < specs.length; i++) {
      if (m[i + 1] !== undefined) { gi = i; break; }
    }
    const matched = m[0];
    const escaped = escapeHtml(matched);
    const spec = gi >= 0 ? specs[gi] : undefined;
    if (spec) {
      out += "<span class=\"" + spec.cls + "\">" + escaped + "</span>";
    } else {
      out += escaped;
    }
    last = re.lastIndex;
    if (m.index === re.lastIndex) re.lastIndex++;
  }
  if (last < code.length) out += escapeHtml(code.slice(last));
  return out;
}
