// Tiny TypeScript syntax highlighter for the playground editor. Builds DOM nodes (no innerHTML),
// so source text can never be interpreted as markup.

const KEYWORDS = new Set([
  'import', 'export', 'from', 'const', 'let', 'var', 'function', 'return', 'if', 'else', 'for', 'while', 'do',
  'switch', 'case', 'default', 'break', 'continue', 'new', 'class', 'extends', 'interface', 'type', 'enum',
  'implements', 'readonly', 'public', 'private', 'protected', 'static', 'async', 'await', 'of', 'in', 'as',
  'typeof', 'instanceof', 'keyof', 'void', 'null', 'undefined', 'true', 'false', 'this', 'throw', 'try',
  'catch', 'finally', 'satisfies', 'get', 'set', 'yield', 'delete', 'override',
]);

// comment | string | number | identifier
const TOKEN = /(\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$))|('(?:\\.|[^'\\\n])*'?|"(?:\\.|[^"\\\n])*"?|`(?:\\.|[^`\\])*`?)|(\b\d[\d_]*(?:\.\d+)?(?:e[+-]?\d+)?\b|\b0x[\da-f]+\b)|([A-Za-z_$][\w$]*)/gi;

export function highlight(src: string): DocumentFragment {
  const out = document.createDocumentFragment();
  let last = 0;
  const span = (cls: string, text: string): void => {
    const s = document.createElement('span');
    s.className = cls;
    s.textContent = text;
    out.append(s);
  };
  for (const m of src.matchAll(TOKEN)) {
    const i = m.index;
    if (i > last) out.append(src.slice(last, i));
    const [text, comment, str, num, ident] = m;
    if (comment !== undefined) span('tk-c', text);
    else if (str !== undefined) span('tk-s', text);
    else if (num !== undefined) span('tk-n', text);
    else if (ident !== undefined) {
      if (KEYWORDS.has(ident)) span('tk-k', text);
      else if (src.charAt(i + text.length) === '(') span('tk-f', text);
      else if (/^[A-Z]/.test(ident)) span('tk-t', text);
      else out.append(text);
    } else out.append(text);
    last = i + text.length;
  }
  if (last < src.length) out.append(src.slice(last));
  out.append('\n'); // keep the last line's height when the file ends with a newline
  return out;
}
