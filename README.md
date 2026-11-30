# QA Interview Notes

A small mobile-first website of short articles on QA interview topics. Its main job is finding things fast: type a word and see every article and every passage where it is mentioned.

## Using it

- **Search.** Type in the box at the top. Results appear as you type, with the matching words highlighted in each passage.
  - Several words: the article must mention all of them.
  - `"quoted words"` must appear exactly as typed.
  - A word matches from the start of a word and ignores a plural ending: `code` finds code, codes and coded. Shorter words find more.
  - The chips under the count filter the results by topic.
- **Open a result** to read the article. The words stay highlighted, and the small bar under the title steps through each match. "Results for…" takes you back to the same place in the list.
- **Browse.** The start page lists every topic. "Priority articles" collects the topics worth knowing best.
- **Keyboard.** `/` jumps to the search box, `↓` and `↑` move through results, `Enter` opens one, `Esc` clears the search.
- Every view has its own address, so links and the Back button work.
- Nothing is stored or sent anywhere. After the first visit the site also opens without a connection.

## Each article

- **In plain words**: an everyday explanation, on the priority topics.
- **Short answer**: what to say aloud in an interview.
- **More detail**: tables, examples and commands.

## Running it locally

The page loads `articles.json`, so it needs a web server; opening `index.html` as a file will not work.

```bash
python3 -m http.server 8000
```

Then open <http://localhost:8000>.

## Files

| File | What it is |
|---|---|
| `index.html` | The page |
| `styles.css` | Layout and colours, light and dark |
| `app.js` | Search, highlighting, views and navigation |
| `articles.json` | The articles |
| `sw.js`, `manifest.webmanifest`, `icon.svg` | Offline support and the home-screen icon |

## Editing the articles

`articles.json` is one array, one article per line, in reading order:

| Field | Meaning |
|---|---|
| `id` | Stable id, used in the article's address |
| `s`, `t`, `tid` | Section, topic name, topic id |
| `q` | The title |
| `plain` | Optional "In plain words" text, HTML |
| `a` | The short answer, plain text |
| `d` | More detail, HTML |
| `pri` | Optional: lists the article under "Priority articles" |
