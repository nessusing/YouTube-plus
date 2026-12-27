// Replies shaped like Gemini Notebook's (recorded 2026-12-22, IDs and texts made up).
export const SOURCE = 'source-0001';
export const NOTEBOOK = 'notebook-0001';

export const sourceRow = (status = 2) => [[SOURCE], 'A talk about trams', [null, 1963, [1797976212, 0], ['rev', [1797976211, 0]], 9, ['https://www.youtube.com/watch?v=aaaaaaaaaaa', 'aaaaaaaaaaa', 'Street Level'], 1], [null, status]];
export const audioRow = (id: string, status = 3) => [id, 'About trams', 1, [[[SOURCE], null, 9]], status, null,
  [null, ['focus', null, null, [[SOURCE]], 'en', true, 2], 'https://x/a', 'https://x/b', false, [['https://x/hls', 2], ['https://lh3.googleusercontent.com/audio', 1, 'audio/mp4']], [90, 279999000]]];
export const reportRow = (id: string, text: string, status = 3) => [id, 'Digest', 2, [[[SOURCE], null, 9]], status, null, null, [text, ['Digest', '']]];
export const quotaReply = (used = 13.77, week = 0.65, audioOk = true) =>
  [1, [[null, null, null, null, 2, [1798533471, 0], week], [null, null, null, null, 1, [1797982671, 0], used, 100 - used]], [3],
    [[1, audioOk || null, 3, 3, 1, 34.73], [7, true, 3, 2, 1, 6.8], [18, true, null, 1, 1, 0.1]]];

export const frame = (id: string | null, data: unknown, status?: number) =>
  `)]}'\n\n120\n${JSON.stringify([['wrb.fr', id, data === undefined ? null : JSON.stringify(data), null, null, status === undefined ? null : [status], 'generic']])}\n25\n[["e",4,null,null,120]]\n`;

/** What Notebook adds for its own page when it has searched the web (2026-12-27). */
export const importCard = (...sources: { id: string; title: string; url: string }[]) =>
  `<a2ui-json>${JSON.stringify([{ version: 'v0.9', createSurface: { surfaceId: 's' } }, { version: 'v0.9', updateComponents: { components: [{ id: 'root', component: 'SourceImportCard', sources }] } }])}</a2ui-json>`;

export const ANSWER = `✔ The digest covers every point of the talk.
Trams pay off only on busy routes [1, 2].

## When a tram is right
- A tram carries more people per driver than a bus [3].
- It needs its own lane [4-6].

?? When is a bus better?
?? What does it cost?`;
