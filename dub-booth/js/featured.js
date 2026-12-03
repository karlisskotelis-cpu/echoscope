/* DUB BOOTH — "Famous scenes" shelf: official, embeddable YouTube clips (played only through YouTube's own
 * embedded player, on demand; nothing is downloaded or stored). Fields: id (11-char YouTube video id), title,
 * source (show / movie), channel (the official uploader), kind ('movie' | 'tv' | 'cartoon'), vertical (9:16 Shorts).
 * Generated from the curated list the orchestrator verified; keep ids and texts exactly. */
(function () {
  'use strict';
  var DB = (window.DB = window.DB || {});
  DB.FEATURED = [
    { id: 'mFl8nzZuExE', title: 'Do You Know the Muffin Man?', source: 'Shrek (2001)', channel: 'Movieclips', kind: 'movie' },
    { id: 'iropsnsCEjA', title: 'The Highest Room in the Tallest Tower', source: 'Shrek (2001)', channel: 'Movieclips', kind: 'movie' },
    { id: 'BDuZqYeNiOA', title: '1.21 Gigawatts', source: 'Back to the Future (1985)', channel: 'Movieclips', kind: 'movie' },
    { id: 're5veV2F7eY', title: 'Meeting the Plastics', source: 'Mean Girls (2004)', channel: 'Movieclips', kind: 'movie' },
    { id: 'I73sP93-0xA', title: 'My Name Is Inigo Montoya', source: 'The Princess Bride (1987)', channel: 'Movieclips', kind: 'movie' },
    { id: 'GwmJ76VjXaE', title: 'You Shall Not Pass', source: 'The Lord of the Rings: The Fellowship of the Ring (2001)', channel: 'The Lord of the Rings', kind: 'movie' },
    { id: '-vZdvDjkm8w', title: 'You Sit on a Throne of Lies', source: 'Elf (2003)', channel: 'Movieclips', kind: 'movie' },
    { id: 'uwBhodM3DRA', title: 'Darth Vader Hires Bounty Hunters', source: 'Star Wars: The Empire Strikes Back (1980)', channel: 'Star Wars', kind: 'movie' },
    { id: 'g2IF5NG2vU4', title: 'Woody Meets Buzz', source: 'Toy Story (1995)', channel: 'Disney Kids', kind: 'movie' },
    { id: 'p2oIXSgqUjk', title: 'Harry and the Snake', source: 'Harry Potter and the Philosopher\'s Stone (2001)', channel: 'Harry Potter', kind: 'movie' },
    { id: 'UJHa8Bjjy1k', title: 'PIVOT! The Couch Up the Stairs', source: 'Friends', channel: 'Friends', kind: 'tv' },
    { id: 'dGLObch14e4', title: 'Joey Doesn\'t Share Food', source: 'Friends', channel: 'Friends', kind: 'tv' },
    { id: 'RzwNs0O_AKc', title: 'Football in the Office', source: 'The Office (US)', channel: 'The Office', kind: 'tv' },
    { id: 'D0C6uKJFUWY', title: 'The Line-Up', source: 'Brooklyn Nine-Nine', channel: 'Brooklyn Nine-Nine', kind: 'tv' },
    { id: 'wpzuaxNZD2k', title: 'SpongeBob\'s Breath Stinks', source: 'SpongeBob SquarePants', channel: 'SpongeBob SquarePants Official', kind: 'cartoon', vertical: true },
    { id: 'w0ar3CMbMbw', title: 'SpongeBob Runs for His Life', source: 'SpongeBob SquarePants', channel: 'SpongeBob SquarePants Official', kind: 'cartoon', vertical: true },
  ];
})();
