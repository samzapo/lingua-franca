import { htmlToBook } from '../mobi/html';
import type { ParsedBook } from '../mobi/types';

export interface SampleBookDef {
  id: string;
  title: string;
  author: string;
  subtitle: string;
  html: string;
}

const SAMPLE_DEFS: SampleBookDef[] = [
  {
    id: 'sample_alice',
    title: "Alice's Adventures in Wonderland",
    author: 'Lewis Carroll',
    subtitle: 'Chapters I–II · Public Domain',
    html: `
      <h1>Chapter I — Down the Rabbit-Hole</h1>
      <p>Alice was beginning to get very tired of sitting by her sister on the bank, and of having nothing to do: once or twice she had peeped into the book her sister was reading, but it had no pictures or conversations in it, “and what is the use of a book,” thought Alice, “without pictures or conversation?”</p>
      <p>So she was considering in her own mind (as well as she could, for the hot day made her feel very sleepy and stupid), whether the pleasure of making a daisy-chain would be worth the trouble of getting up and picking the daisies, when suddenly a White Rabbit with pink eyes ran close by her.</p>
      <p>There was nothing so <em>very</em> remarkable in that; nor did Alice think it so very much out of the way to hear the Rabbit say to itself, “Oh dear! Oh dear! I shall be late!” (when she thought it over afterwards, it occurred to her that she ought to have wondered at this, but at the time it all seemed quite natural); but when the Rabbit actually took a watch out of its waistcoat-pocket, and looked at it, and then hurried on, Alice started to her feet, for it flashed across her mind that she had never before seen a rabbit with either a waistcoat-pocket, or a watch to take out of it, and burning with curiosity, she ran across the field after it, and fortunately was just in time to see it pop down a large rabbit-hole under the hedge.</p>
      <p>In another moment down went Alice after it, never once considering how in the world she was to get out again.</p>
      <p>The rabbit-hole went straight on like a tunnel for some way, and then dipped suddenly down, so suddenly that Alice had not a moment to think about stopping herself before she found herself falling down a very deep well.</p>
      <p>Either the well was very deep, or she fell very slowly, for she had plenty of time as she went down to look about her and to wonder what was going to happen next. First, she tried to look down and make out what she was coming to, but it was too dark to see anything; then she looked at the sides of the well, and noticed that they were filled with cupboards and book-shelves; here and there she saw maps and pictures hung upon pegs. She took down a jar from one of the shelves as she passed; it was labelled “ORANGE MARMALADE,” but to her great disappointment it was empty: she did not like to drop the jar for fear of killing somebody, so managed to put it into one of the cupboards as she fell past it.</p>
      <p>“Well!” thought Alice to herself, “after such a fall as this, I shall think nothing of tumbling down stairs! How brave they will all think me at home! Why, I would not say anything about it, even if I fell off the top of the house!”</p>
      <p>Down, down, down. Would the fall <em>never</em> come to an end? “I wonder how many miles I have fallen by this time?” she said aloud. “I must be getting somewhere near the centre of the earth. Let me see: that would be four thousand miles down, I think—”</p>
      <p>Suddenly, thump! thump! down she came upon a heap of sticks and dry leaves, and the fall was over. Alice was not a bit hurt, and she jumped up on to her feet in a moment: she looked up, but it was all dark overhead; before her was another long passage, and the White Rabbit was still in sight, hurrying down it. There was not a moment to be lost: away went Alice like the wind, and was just in time to hear it say, as it turned a corner, “Oh my ears and whiskers, how late it is getting!”</p>
      <p>She was close behind it when she turned the corner, but the Rabbit was no longer to be seen: she found herself in a long, low hall, which was lit up by a row of lamps hanging from the roof. There were doors all round the hall, but they were all locked; and when Alice had been all the way down one side and up the other, trying every door, she walked sadly down the middle, wondering how she was ever to get out again.</p>
      <p>Suddenly she came upon a little three-legged table, all made of solid glass; there was nothing on it except a tiny golden key, and Alice’s first thought was that it might belong to one of the doors of the hall; but, alas! either the locks were too large, or the key was too small, but at any rate it would not open any of them. However, on the second time round, she came upon a low curtain she had not noticed before, and behind it was a little door about fifteen inches high: she tried the little golden key in the lock, and to her great delight it fitted!</p>
      <p>Alice opened the door and found that it led into a small passage, not much larger than a rat-hole: she knelt down and looked along the passage into the loveliest garden you ever saw. How she longed to get out of that dark hall, and wander about among those beds of bright flowers and those cool fountains, but she could not even get her head through the doorway.</p>

      <h1>Chapter II — The Pool of Tears</h1>
      <p>“Curiouser and curiouser!” cried Alice (she was so much surprised, that for the moment she quite forgot how to speak good English); “now I am opening out like the largest telescope that ever was! Good-bye, feet!” (for when she looked down at her feet, they seemed to be almost out of sight, they were getting so far off).</p>
      <p>Just then her head struck against the roof of the hall: in fact she was now more than nine feet high, and she at once took up the little golden key and hurried off to the garden door. Poor Alice! It was as much as she could do, lying down on one side, to look through into the garden with one eye; but to get through was more hopeless than ever: she sat down and began to cry again.</p>
      <p>“You ought to be ashamed of yourself,” said Alice, “a great girl like you, to go on crying in this way! Stop this moment, I tell you!” But she went on all the same, shedding gallons of tears, until there was a large pool all round her, about four inches deep and reaching half down the hall.</p>
      <p>After a time she heard a little pattering of feet in the distance, and she hastily dried her eyes to see what was coming. It was the White Rabbit returning, splendidly dressed, with a pair of white kid gloves in one hand and a large fan in the other: he came trotting along in a great hurry, muttering to himself as he came, “Oh! the Duchess, the Duchess! Oh! will she not be savage if I have kept her waiting!”</p>
      <p>Alice felt so desperate that she was ready to ask help of any one; so, when the Rabbit came near her, she began, in a low, timid voice, “If you please, sir—” The Rabbit started violently, dropped the white kid gloves and the fan, and scuttled away into the darkness as hard as he could go.</p>
    `,
  },
  {
    id: 'sample_wild',
    title: 'The Call of the Wild',
    author: 'Jack London',
    subtitle: 'Chapter I · Public Domain',
    html: `
      <h1>Chapter I — Into the Primitive</h1>
      <p>Buck did not read the newspapers, or he would have known that trouble was brewing, not alone for himself, but for every tide-water dog, strong of muscle and with warm, long hair, from Puget Sound to San Diego. Because men, groping in the Arctic darkness, had found a yellow metal, and because steamship and transportation companies were booming the find, thousands of men were rushing into the Northland. These men wanted dogs, and the dogs they wanted were heavy dogs, with strong muscles by which to toil, and furry coats to protect them from the frost.</p>
      <p>Buck lived at a big house in the sun-kissed Santa Clara Valley. Judge Miller’s place, it was called. It stood back from the road, half hidden among the trees, through which glimpses could be caught of the wide cool veranda that ran around its four sides. The house was approached by gravelled driveways which wound about through wide-spreading lawns and under the interlacing boughs of tall poplars.</p>
      <p>At the rear things were on even a more spacious scale than at the front. There were great stables, where a dozen grooms and boys held forth, rows of vine-clad servants’ cottages, an endless and orderly array of outhouses, long grape arbors, green pastures, orchards, and berry patches. Then there was the pumping plant for the artesian well, and the big cement tank where Judge Miller’s boys took their morning plunge and kept cool in the hot afternoon.</p>
      <p>And over this great demesne Buck ruled. Here he was born, and here he had lived the four years of his life. It was true, there were other dogs. There could not but be other dogs on so vast a place, but they did not count. They came and went, resided in the populous kennels, or lived obscurely in the recesses of the house. But Buck was neither house-dog nor kennel-dog. The whole realm was his. He plunged into the swimming tank or went hunting with the Judge’s sons; he escorted Mollie and Alice, the Judge’s daughters, on long twilight or early morning rambles; on wintry nights he lay at the Judge’s feet before the roaring library fire; he carried the Judge’s grandsons on his back, or rolled them in the grass, and guarded their footsteps through wild adventures down to the fountain in the stable yard, and even beyond, where the paddocks were, and the berry patches.</p>
      <p>In the fall of the year, when the air turned cold and the sky grew gray, the big dog stood at the edge of the road and listened to the wind moving through the dark hills. Far to the north lay snow, ice, fire, and silence — a strange world waiting for him.</p>
    `,
  },
  {
    id: 'sample_pride',
    title: 'Pride and Prejudice',
    author: 'Jane Austen',
    subtitle: 'Chapters I–II · Public Domain',
    html: `
      <h1>Chapter I</h1>
      <p>It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife.</p>
      <p>However little known the feelings or views of such a man may be on his first entering a neighbourhood, this truth is so well fixed in the minds of the surrounding families, that he is considered the rightful property of some one or other of their daughters.</p>
      <p>“My dear Mr. Bennet,” said his lady to him one day, “have you heard that Netherfield Park is let at last?”</p>
      <p>Mr. Bennet replied that he had not.</p>
      <p>“But it is,” returned she; “for Mrs. Long has just been here, and she told me all about it.”</p>
      <p>Mr. Bennet made no answer.</p>
      <p>“Do you not want to know who has taken it?” cried his wife impatiently.</p>
      <p>“<em>You</em> want to tell me, and I have no objection to hearing it.”</p>
      <p>This was invitation enough.</p>
      <p>“Why, my dear, you must know, Mrs. Long says that Netherfield is taken by a young man of large fortune from the north of England; that he came down on Monday in a chaise and four to see the place, and was so much delighted with it, that he agreed with Mr. Morris immediately; that he is to take possession before Michaelmas, and some of his servants are to be in the house by the end of next week.”</p>
      <p>“What is his name?”</p>
      <p>“Bingley.”</p>
      <p>“Is he married or single?”</p>
      <p>“Oh! Single, my dear, to be sure! A single man of large fortune; four or five thousand a year. What a fine thing for our girls!”</p>
      <p>“How so? How can it affect them?”</p>
      <p>“My dear Mr. Bennet,” replied his wife, “how can you be so tiresome! You must know that I am thinking of his marrying one of them.”</p>
      <p>“Design! Nonsense, how can you talk so! But it is very likely that he <em>may</em> fall in love with one of them, and therefore you must visit him as soon as he comes.”</p>
      <p>“I see no occasion for that. You and the girls may go, or you may send them by themselves, which perhaps will be still better, for as you are as handsome as any of them, Mr. Bingley might like you the best of the party.”</p>

      <h1>Chapter II</h1>
      <p>Mr. Bennet was among the earliest of those who waited on Mr. Bingley. He had always intended to visit him, though to the last always assuring his wife that he should not go; and till the evening after the visit was paid she had no knowledge of it. It was then disclosed in the following manner. Observing his second daughter employed in trimming a hat, he suddenly addressed her with:</p>
      <p>“I hope Mr. Bingley will like it, Lizzy.”</p>
      <p>“We are not in a way to know <em>what</em> Mr. Bingley likes,” said her mother resentfully, “since we are not to visit.”</p>
      <p>“But you forget, mamma,” said Elizabeth, “that we shall meet him at the assemblies, and that Mrs. Long promised to introduce him.”</p>
      <p>“I do not believe Mrs. Long will do any such thing. She has two nieces of her own. She is a selfish, hypocritical woman, and I have no opinion of her.”</p>
      <p>“No more have I,” said Mr. Bennet; “and I am glad to find that you do not depend on her serving you.”</p>
    `,
  },
];

export const SAMPLE_BOOKS: { id: string; title: string; author: string; subtitle: string }[] =
  SAMPLE_DEFS.map(({ id, title, author, subtitle }) => ({ id, title, author, subtitle }));

export function loadSampleBook(id: string): ParsedBook {
  const def = SAMPLE_DEFS.find((b) => b.id === id) ?? SAMPLE_DEFS[0];
  const chapters = htmlToBook(def.html, def.title);
  const totalWords = chapters.reduce((acc, c) => acc + c.wordCount, 0);
  return {
    id: def.id,
    metadata: {
      title: def.title,
      author: def.author,
      format: 'sample',
      language: 'en',
    },
    chapters,
    totalWords,
    warnings: [],
  };
}
