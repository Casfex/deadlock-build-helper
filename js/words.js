/* Build texts in other languages: what they mean for the advice (order, how many, core or optional, which part of the match) and how they read in English.
   Known texts come from data/foreign.js. Nothing is sent to a translation website. */
(function (g) {
  'use strict';
  const KNOWN = g.DBH_FOREIGN || (typeof require === 'function' ? require('../data/foreign.js') : {});
  const FOREIGN = /[^\u0000-\u024f\u2000-\u2bff\ufe0f\u{1f000}-\u{1faff}]/u;
  const NUMBERS = { 一: 1, 二: 2, 两: 2, 兩: 2, 三: 3, 四: 4, 하나: 1, 한: 1, 둘: 2, 두: 2, 세: 3, один: 1, одну: 1, одного: 1, одна: 1, два: 2, две: 2, двух: 2, три: 3, หนึ่ง: 1, สอง: 2, 一つ: 1, 二つ: 2 };
  const number = (w) => NUMBERS[w] || Number(w) || null;
  const CY = '(?<![а-яёіїєґ])'; // the start of a Russian or Ukrainian word

  const NO_ORDER = new RegExp(['(?:不|别|別|无需|不用|没有?|沒有?)(?:用|要|必|按|需要|是|一定|非要)*(?:从左到右|從左到右|顺序|順序|顺出|順出)', '(?:顺序|順序)(?:随意|隨意|灵活|无所谓|不限)', '순서\\s*(?:자유|상관\\s*없)', '順番(?:は|に)?(?:自由|関係な|問わ)',
    '(?:порядок|порядке)\\s+не\\s*важ', 'в\\s+(?:любом|сво[её]м)\\s+порядке', 'в\\s+своєму\\s+порядку', 'ไม่ต้องเรียง'].join('|'), 'i');
  const ORDER = new RegExp(['左\\s*(?:到|往|至|向|→|-+>?)\\s*右', '(?:按|依)(?:照)?(?:顺序|順序)', '(?:顺序|順序)(?:出|购买|購買|做|买)', '(?:顺着|順著|顺|順)(?:出|做|买)', '왼쪽에서\\s*오른쪽', '순서대로', '左から右', '順番に', 'слева\\s*направо', 'зліва\\s*направо', 'по\\s+(?:порядку|очереди|черзі)', 'ซ้ายไปข'].join('|'), 'i');
  const NEVER = new RegExp(['^(?:请)?(?:别|別|不要|勿)(?:买|買|出|购买)', '사지\\s*마', '買わない|買うな', CY + 'не\\s+(?:покупа|бери|брать|купу)', 'อย่าซื้อ|ห้ามซื้อ'].join('|'), 'i');
  const OF = [/([一二两兩三四五六七2-9])\s*[选選]\s*([一二两兩三1-3])/, /([2-6])\s*(?:개\s*)?중\s*(하나|한|둘|두|[1-3])/];
  const TAKE = [/(?:[选選]|只(?:出|买|買|要))\s*([一二两兩三1-3])\s*[件个個]/, /택\s*([1-3])/, /(?:どれか|いずれか|どちらか)\s*(一つ|二つ|[1-2])/, /(один|одну|одна|два|две|[1-3])\s+(?:из|з)\s+(?:этих|них|цих|двух|тр[её]х|[2-6])/i, /เลือก\s*([1-3]|หนึ่ง|สอง)/];
  const LEAST = [/(?:至少|最少)(?:要)?(?:出|买|買|选|選)?\s*([一二两兩三四1-4])\s*[件个個]/, /최소\s*(하나|둘|두|세|[1-4])/, /(?:最低|少なくとも)\s*(一つ|二つ|[1-4])/, /(?:минимум|мінімум|хотя бы|не менее)\s+(один|одну|два|две|три|[1-4])/i, /อย่างน้อย\s*([1-4])/];
  const MOST = [/(?:最多|不超过|不超過)(?:出|买|買|选|選)?\s*([一二两兩三四1-4])\s*[件个個]/, /최대\s*(하나|둘|두|세|[1-4])/, /(?:максимум|не более|не больше|не більше)\s+(один|одного|одну|два|двух|три|[1-4])/i, /ไม่เกิน\s*([1-4])/];

  // What a title says, in the order the words appear in it.
  const TITLE = [
    ['Mid to late', /中\s*[-~至到]*\s*(?:期\s*[-~至到]*\s*)?后期|中後期|중\s*후반|중후반/],
    ['After lane', /对线期?(?:后(?!期)|结束)|對線期?(?:後(?!期)|結束)|(?<![а-яёіїєґ])после\S?\s+(?:лайн|л[еэ]йн|лини)[а-яё]*/i],
    ['Early', /(?<![а-яёіїєґ])(?:в\s+)?кон(?:ец|це)\s+(?:лайн|л[еэ]йн|лини)[а-яё]*|最[后後][^，。]{0,4}(?:对线|對線)期?/i], // the last part of the lane is still early
    ['Early', new RegExp(['前期|前中期|初期|早期|开局|開局|对线|對線|线上', '초반|라인전', '序盤|レーン', CY + '(?:ранн|начал|старт|лайн|л[еэ]йн|лини[яиюй](?![а-яё])|почат|ерли)', 'ต้นเกม|เริ่มเกม|ยืนเลน'].join('|'), 'i')],
    ['Mid', new RegExp(['中期|中盘|中盤', '중반', CY + '(?:мид|середин|средн|мідгейм)', 'กลางเกม'].join('|'), 'i')],
    ['Late', new RegExp(['后期|後期|末期|最后|最後', '후반', '終盤|後半', CY + '(?:(?:гипер[-\\s]*)?л[еэ]йт|конец|конечная|финал|в конце(?![а-яё])|поздн|эндшпил|пізн)', 'ท้ายเกม|หลังเกม|ช่วงท้าย'].join('|'), 'i')],
    ['optional', new RegExp(['可选|可選|自选|自選|备选|備選|选择装|按需|看需求|看情况|看情況|视情况|其余|其他', '옵션|선택|필요', 'オプション|任意|状況|お好み', CY + '(?:ситуа|опцион|на выбор|если|якщо|мейби|мб(?![а-яё])|доп|додатк)', 'необязат|по необход', 'ตัวเลือก|ถ้า|เสริม'].join('|'), 'i')],
    ['counter', new RegExp(['针对|針對|克制|反制', '카운터', 'カウンター|対策', CY + '(?:контр|против|проти|анти)', 'แก้ทาง'].join('|'), 'i')],
    ['survival', new RegExp(['生存|保命|防装|防裝|防御|防禦|抗压|抗壓', '생존|방어', '防御|生存', CY + '(?:защит|выжи|живуч|захист)', 'ป้องกัน|ของกัน'].join('|'), 'i')],
    ['core', new RegExp(['核心(?!思)|必出|必买|必買|必备|必備', '핵심|코어|필수', 'コア|必須', CY + '(?:основ|обязат|кор(?![а-яё])|обов)', 'จำเป็น|ต้องออก|ของหลัก'].join('|'), 'i')],
    ['damage', new RegExp(['伤害|傷害|输出|輸出', '공격|딜', '火力|ダメージ', CY + '(?:урон|дамаг|шкод)', 'ดาเมจ'].join('|'), 'i')],
  ];
  const COPY = /^\[(.*)\]\s*的副本$|^Копи[яі]\s+[«"](.*)[»"]$|^(.*)의 사본$/i;

  const clean = (text) => String(text || '').trim();
  const first = (list, text) => { for (const re of list) { const m = text.match(re); if (m) return m; } return null; };

  /** The rules in a text, in the English words the engine looks for. count = how many items the section has. */
  function rules(text, count) {
    const out = [];
    if (NO_ORDER.test(text)) out.push('no fixed order'); else if (ORDER.test(text)) out.push('left to right');
    const of = first(OF, text), take = first(TAKE, text), most = first(MOST, text), least = first(LEAST, text);
    // "One of three" in the note of a section with ten items is about three of them, not about the section.
    if (of ? number(of[1]) === count && number(of[2]) < count : take && !of) out.push('choose ' + number(of ? of[2] : take[1]));
    else if (most) out.push('at most ' + number(most[1]) + ', max ' + number(most[1]));
    if (least) out.push('at least ' + number(least[1]));
    return out.join(', ');
  }
  /** A short English title for a foreign one, from the words that are known. '' when there are none. */
  function title(text, count) {
    // In a long title only the first part says what the section is.
    let left = text.length > 16 ? text.split(/[，。！？、；：,.!?;:（(【\[|—]/).find((x) => clean(x)) || text : text; const found = [];
    for (const [word, re] of TITLE) { const m = left.match(re); if (m) { found.push([text.indexOf(m[0]), word]); left = left.replace(m[0], ' '); } }
    const words = found.sort((a, b) => a[0] - b[0]).map((x) => x[1]), rule = rules(text, count).replace(/, max \d/, '');
    const all = words.concat(rule ? [rule] : []).join(', ');
    return all && all[0].toUpperCase() + all.slice(1);
  }
  /** A section title or note. text = what to show, parse = what the rules are read from, original = the foreign text when `text` is English. */
  function read(raw, count, isTitle) {
    const text = clean(raw);
    if (Object.hasOwn(KNOWN, text)) return { text: KNOWN[text], parse: KNOWN[text], original: text, never: NEVER.test(text) };
    if (!FOREIGN.test(text)) return { text, parse: text, original: '', never: false };
    const never = NEVER.test(text);
    if (!isTitle) return { text, parse: `${text} | ${rules(text, count)}`, original: '', never };
    const english = title(text, count);
    return { text: english, parse: `${english} | ${rules(text, count)} | ${text}`, original: text, never };
  }
  /** The name of a build. Unknown ones stay as they are: a name can not be guessed. */
  function buildName(raw) {
    const text = clean(raw);
    if (Object.hasOwn(KNOWN, text)) return { text: KNOWN[text], original: text };
    const m = text.match(COPY), inside = m && (m[1] || m[2] || m[3]);
    return inside ? { text: 'Copy of ' + buildName(inside).text, original: text } : { text, original: '' };
  }

  const W = { read, buildName, foreign: (text) => FOREIGN.test(text) };
  g.DBH_WORDS = W; if (typeof module !== 'undefined') module.exports = W;
})(typeof window !== 'undefined' ? window : globalThis);
