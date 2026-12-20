import { vttToSrt, vttToTxt } from './captions'

// formas válidas de WebVTT que o arquivo da Udemy pode trazer
const vtt = [
  'WEBVTT\r\nKind: captions',
  'NOTE gerado automaticamente\r\ncom --- duas linhas',
  'STYLE\r\n::cue { color: red }',
  '1\r\n00:00:00.000 --> 00:00:05.000\r\nFirst <b>cue</b>, with a tag',
  '00:05.000 --> 00:07.500 align:start position:10%\r\nno number, short time &amp; settings',
  'intro\r\n00:00:08.000 --> 00:00:09.000\r\n<v Speaker>two</v>\r\nlines',
  '3\r\n00:00:10.000 --> 00:00:11.000\r\n<i></i>',
  '123:00:00.000 --> 123:00:01.000\r\nlong',
].join('\r\n\r\n')

test('WebVTT becomes valid SRT: renumbered, comma times with hours, no tags/settings/notes', () => {
  expect(vttToSrt(vtt)).toBe(
    [
      '1\n00:00:00,000 --> 00:00:05,000\nFirst cue, with a tag\n',
      '2\n00:00:05,000 --> 00:00:07,500\nno number, short time & settings\n',
      '3\n00:00:08,000 --> 00:00:09,000\ntwo\nlines\n',
      '4\n123:00:00,000 --> 123:00:01,000\nlong\n',
    ].join('\n'),
  )
})

test('TXT keeps only the spoken text, one cue per line', () => {
  expect(vttToTxt(vtt)).toBe(
    'First cue, with a tag\nno number, short time & settings\ntwo\nlines\nlong',
  )
})
