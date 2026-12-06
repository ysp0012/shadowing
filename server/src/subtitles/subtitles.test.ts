import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSubtitle } from './parse.js';
import { toCues, detectLang, mergeTracks } from './bilingual.js';
import { decodeText } from './decode.js';
import { langFromName } from './tracks.js';

const bilingualSrt = `1
00:15:47,120 --> 00:15:51,800
What is required of us now is a new era of responsibility
我们现在需要做的是开创负责任的新时代

2
00:15:52,000 --> 00:15:55,100
<i>a recognition, on the part of every American</i>
每一位美国人都需要认识到
`;

test('srt bilingual split', () => {
  const cues = toCues(parseSubtitle(bilingualSrt, '.srt'));
  assert.equal(cues.length, 2);
  assert.equal(cues[0].en, 'What is required of us now is a new era of responsibility');
  assert.equal(cues[0].zh, '我们现在需要做的是开创负责任的新时代');
  assert.equal(cues[0].start, 947.12);
  assert.equal(cues[1].en, 'a recognition, on the part of every American');
  assert.equal(detectLang(cues), 'bilingual');
});

test('vtt english only', () => {
  const vtt = `WEBVTT\n\n00:01.000 --> 00:03.500\nHello there,\nhow are you?\n\n00:04.000 --> 00:05.000\n♪\n`;
  const cues = toCues(parseSubtitle(vtt, '.vtt'));
  assert.equal(cues.length, 1);
  assert.equal(cues[0].en, 'Hello there, how are you?');
  assert.equal(cues[0].zh, '');
  assert.equal(detectLang(cues), 'en');
});

test('ass with \\N and override tags, and same-time dialogue pairs', () => {
  const ass = `[Script Info]
Title: x

[V4+ Styles]
Format: Name, Fontname

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,{\\fs20}伙计们，我父母还在生气\\N{\\fnArial}Guys, my parents are still angry
Dialogue: 0,0:00:04.00,0:00:06.00,CN,,0,0,0,,你好
Dialogue: 0,0:00:04.00,0:00:06.00,EN,,0,0,0,,Hello, world
`;
  const cues = toCues(parseSubtitle(ass, '.ass'));
  assert.equal(cues.length, 2);
  assert.equal(cues[0].zh, '伙计们，我父母还在生气');
  assert.equal(cues[0].en, 'Guys, my parents are still angry');
  assert.equal(cues[1].en, 'Hello, world');
  assert.equal(cues[1].zh, '你好');
});

test('merge separate english and chinese tracks', () => {
  const en = toCues(parseSubtitle(`1\n00:00:01,000 --> 00:00:03,000\nHi\n\n2\n00:00:04,000 --> 00:00:06,000\nBye\n`, '.srt'));
  const zh = toCues(parseSubtitle(`1\n00:00:01,100 --> 00:00:02,900\n嗨\n\n2\n00:00:04,200 --> 00:00:06,100\n再见\n`, '.srt'));
  const merged = mergeTracks(en, zh);
  assert.deepEqual(merged.map((c) => c.zh), ['嗨', '再见']);
});

test('gbk and utf-16 decoding', () => {
  const gbk = Buffer.from([0xc4, 0xe3, 0xba, 0xc3]); // 你好
  assert.equal(decodeText(gbk), '你好');
  const u16 = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('Hi 你', 'utf16le')]);
  assert.equal(decodeText(u16), 'Hi 你');
});

test('language from filename', () => {
  assert.equal(langFromName('.en'), 'en');
  assert.equal(langFromName('.chs'), 'zh');
  assert.equal(langFromName('.chs&eng'), 'bilingual');
  assert.equal(langFromName('.简体&英文'), 'bilingual');
  assert.equal(langFromName('.zh-CN'), 'zh');
  assert.equal(langFromName(''), undefined);
});
