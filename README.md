# Artistly Book Templates: the community library

Book text templates shared by people who make books with the [Artistly Books](https://docs.wesdev.com.au) skill's book builder. Each template is a look for a book's words: fonts, sizes, colours, spacing and layout for picture books, cookbooks, chapter books and novels, or comics and manga.

You can browse and use them from inside the book builder: on the **Book text** step, press **Community templates...**, pick one, and press **Use**. The builder downloads the template from this repository, checks it, and applies it to your book. Your words and pictures are never touched, and Undo takes you back.

## What a template holds

Text settings only. A template never contains a book's words, pictures or page list, and it never runs anything: the builder reads it as data. Its fonts are either:

- **Google Fonts**, named by family; the builder downloads them from Google's font repository when the template is applied, or
- **font files inside the template**, only when the font's own licence (read from the font file) is the [SIL Open Font License](https://openfontlicense.org) or the [Apache License](https://www.apache.org/licenses/LICENSE-2.0). They are saved into your book's `fonts` folder with their licence.

## Licence

Every template here is given to the public domain under [CC0 1.0](LICENSE): use it in any book, including books you sell, with no credit needed. The library shows who made each one, and a mention is always welcome.

Fonts are not covered by CC0: each keeps its own licence (OFL or Apache), which goes into your book's `fonts` folder with it.

## Share your own template

1. In the book builder, set up your book's text the way you like it on the **Book text** step.
2. Press **Share template file...**, give it a name, and press **Make share file**. It downloads `name.book-template.json`, and the status line offers `name.preview.png`, a picture of the page on screen: download that too. The preview is published with the template and shows that page's words and picture, so choose a page you are happy to show.
3. Open a **[Share a template](../../issues/new?template=submit-template.yml)** issue here, fill it in, and drag both files into their boxes.

A check runs straight away and comments on the issue: it says what to change if something isn't right, and editing the issue runs it again. When it passes, the maintainer looks at the template and publishes it. If you use git, you can open a pull request instead, adding a folder as described in the pull request template; the same checks run on it.

### What the check looks for

- The file was made by the builder (`"format": "wesdev-book-template"`, `"format_version": 1`) and holds only the settings a template of its kind uses.
- No words, pictures, pages or links: settings are short values, and the only links allowed are Google Fonts references.
- Every font file it names is inside it, and each one's licence, read from the font itself, is OFL or Apache. A font file can be up to 20 MB, and a template up to 25 MB.
- The preview is a PNG, 200 to 2400 pixels a side, up to 3 MB.
- The name isn't already in the library.

## For the maintainer

- Issue route: a passing issue gets the `checks passed` label. Add `approved` to it: the workflow checks it again and opens a pull request adding `templates/<folder>/`. Merging that pull request publishes it.
- `index.json` is rebuilt by the **Check templates** workflow on every push to `main`; never edit it by hand.
- Run the checks locally with `node tools/build-index.mjs --check` (Node 20 or later, no packages).
- The repository setting *Actions: Allow GitHub Actions to create and approve pull requests* must stay on for the approve step.

## Layout

```
index.json                                  the list the builder reads (generated)
templates/<folder>/template.book-template.json
templates/<folder>/preview.png
templates/<folder>/entry.json               name, book type, description, credit, licence
tools/                                      the checks and the index builder
```
