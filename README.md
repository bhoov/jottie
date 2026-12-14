# Jottie

Edit any webpage, leaving feedback for your agent

Tap a paragraph on your phone, suggest a rewrite, and leave a comment in the same place.
Jottie saves the original text, proposed changes, and comments in a local file your coding agent can read.
It leaves your source files untouched.

## Quick start

With Node.js 20 or later, start your website as usual.
In a second terminal, run Jottie with the local address of the page you want to review.

```sh
npx @bhoov/jottie http://localhost:5173/
```

For a self-contained HTML file, skip the development server.

```sh
npx @bhoov/jottie ./article.html
```

To pin Jottie to a project, install it as a development dependency.

```sh
npm install --save-dev @bhoov/jottie
```

Jottie has no runtime dependencies.
It prints a private review link and the path to `feedback.json`.

## Review from a phone

In T3 Code, ask your agent to run Jottie and paste the printed review link into chat.
Long-press that link and choose **Open on this device**.
Enable the [preview tunnel](https://t3.codes/docs/remote-access) on the host if the option is missing.

Other editors can forward the review server port to the phone.
Without forwarding, a localhost link on a phone points to the phone itself.

1. In **Edit**, tap a passage to suggest text, add a comment, or do both.
   Clear the suggested text to propose deletion.
   Tap a figure, table, or equation to comment on it.
2. Tap another passage to continue, or tap **Done**.
   **Cancel** restores the version you opened.
   Wait for **Saved** before closing the page.
3. Switch to **Read** to use page controls.
   Open **Notes** to revisit feedback or copy a backup.
4. Ask your agent to read the printed feedback file and apply the changes.
   Reload the page after the source changes.
5. Ask your agent to archive the notes it addressed.
   Archived notes no longer mark the page; open **Archived** to read them again.

Here is a sample request.

> Read the Jottie feedback file you just printed.
> Match each note to the original passage, apply the suggested edits, and flag anything that no longer matches.
> Then archive the notes you addressed with `npx @bhoov/jottie archive <feedback file>`.

`jottie archive <feedback.json>` archives every note.
`jottie archive <feedback.json> 1 3` archives only notes 1 and 3, numbered as in the review text of the feedback file.

Jottie does not start an agent session or send messages automatically.
Press Ctrl+C to stop the server.
Run the same command in the same project to reopen the notes at a new link.
By default, Jottie stores feedback in a per-page folder under `$XDG_STATE_HOME/jottie` or `~/.local/state/jottie`.

## Options

| Option | Effect |
| --- | --- |
| `--selector "#content"` | Select the container to review. The default is the first article, then main, then body. |
| `--port 4329` | Choose a local port for the review link. By default Jottie picks a free port. |
| `--help` | Show usage and examples. |
| `--version` | Print the installed version. |

Use `data-review-ignore` to skip a subtree.
Use `data-review-target="Chart"` to make an element a single comment target.

## Supported pages

- Review one trusted page at a time.
  Anyone who can reach the private link can read and change the feedback.
  Scripts on the page can access the review.
- URL mode reads an HTTP localhost page and its same-origin assets.
  Use the final URL after redirects.
  Jottie does not forward logins, form submissions, WebSockets, or live reload.
  Refresh manually after editing the source.
- File mode expects inline scripts, styles, and images.
  For separate assets, use your development server and URL mode.

## Embed the browser editor

For sites with a bundler, import the editor and its stylesheet after rendering the article.

```js
import { mountReview } from '@bhoov/jottie'
import '@bhoov/jottie/style.css'

const article = document.querySelector('article')
const unmount = mountReview(article, { page: location.pathname })
```

Call `unmount()` before navigating away.
The embedded editor uses browser storage when available and offers a copy for chat.
Use the command-line server for automatic saves to disk.

## Run from source

Clone this repository and run the command with Node.js 20 or later.
No installation or build step is required.

```sh
git clone https://github.com/bhoov/jottie.git
cd jottie
node cli.js http://localhost:5173/
```

Run `npm test` to pack the project, install it offline in a temporary directory, and check that feedback saves without changing the source page.
Run `npm pack` to create the release archive.

## License

Apache-2.0
