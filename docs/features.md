# What Foyer adds

Every row has its own switch in **Customize Foyer**, except where it says otherwise.

![The home screen](images/home.jpg)

## Home

| Part | What it does |
| --- | --- |
| Greeting | Good morning, with your name and a line of your own |
| Project picker | T3's own picker, restyled as one small line. No switch |
| One, Compare, Swarm | One agent, several models side by side, or one agent that leads a team |
| Glass composer | The composer takes a clear tint of the wallpaper |
| Composer tint | A band of the theme's accents under the composer. Off to begin with |
| Ask my brain | Starts a thread that answers from your notes. The plus saves a new note |
| Insight | One fact about your week. Click it for the next one |
| Inbox | Approvals, questions, next steps, failures and interruptions from every project, with what is still running |
| Pick up where you left off | Finished threads to review, then recent projects with their next step |
| Activity bars | Active threads for each project, or [your own numbers](customize.md#your-own-numbers) |
| Trend lines | Threads for each model, or your own numbers |
| Scheduled tasks | What runs without you, with **Run now**. Off to begin with |
| Notes | A text box that stays on this device. Off to begin with |

## Header

The buttons are grouped by what a press does, and each kind has its own look. The top line of a list names the project or the thread it belongs to. With one list open, move the pointer along to see the next.

| Part | Kind | What it does |
| --- | --- | --- |
| Decisions | A list of the project. An arrow marks every list | What you answered in this project's question cards and what you saved from a message, newest first, with a search and a link to each thread. Questions still open there come first |
| Context | A list of the project | Every README, AGENTS.md, CLAUDE.md, GEMINI.md and similar guide in the project's folders, grouped by folder, with its links and notes. A guide opens as T3's own file view draws it, with its pictures and tables. A link to another document opens it in the same place, and Back returns |
| Loops | A list of the project | This project's scheduled tasks. On a page that belongs to no project, all of them |
| Artifacts | A list of the thread | The HTML pages a thread published, HTML files it created and its plans. A page opens in T3's own viewer |
| Cache and tokens | A number to read | How large the chat is now. When the prompt cache is about to run out, the time left stands beside it, and then that it is cold. Click it for the cache time and for what the thread and its subagents have used |
| Mark | An action, outlined | Draws a box on a picture, PDF or page, [explained below](#answers-and-reviews) |
| Focus mode | Look, on Home | Hides the cards and controls until you want them back |
| Wallpaper | A list for the look | Every wallpaper, with one choice for Home, one for Foyer's pages and one for your chats. **Add an image** brings your own, and so does dropping one on the list. It starts with the place you are looking at |
| Live activity | A panel to show or hide, beside T3's own | What the agent does to your files, [explained below](#live-activity). The button stays pressed while the panel is open |

The names go when the thread's title needs the room. In a small window Context, Loops, Artifacts, the wallpaper and the number move into a menu behind three dots, and in a very small one everything but Live activity does.

![A project's decisions in a thread](images/thread.jpg)

## Answers and reviews

| Part | What it does |
| --- | --- |
| Save as decision | The signpost button under your messages and under the last reply of each turn. It takes the words you selected, or a short message as it is, and you can change them before you save. T3's bar beside selected words has the button too. Each message holds one decision, and the same button changes or removes it |
| Note on an answer | **Add a note** on a question card. The note goes along with the answer you pick |
| Written questions | Lists threads that ended with a question or a next step in plain text in the Inbox and in Open Loops. The cross in the Inbox puts one aside |
| Mark a place | Press ⌘⌥X, drag a box, and say what should change. The cut-out, its position and your note go into the message you are writing. It works on an enlarged picture too |
| Same file warning | Appears in the header when two agents of the open thread change one file within five minutes, and names both |
| Keep or undo in documents | Goes through each change agents made to a Markdown file. **Undo** puts back that one change and leaves the rest |
| Links in a browser profile | Right-click a link in a chat, and **Open in integrated browser** leads to the profiles of T3's browser. The first one is your usual profile. A plain click works as before |

What to know about them:

- The cache time comes from the agent. Claude reports it and the others do not, so for them the panel only shows tokens.
- T3 counts subagents and compaction as one number, so the panel does as well.
- Answers to question cards are in Decisions by themselves. A decision in a normal message needs the button, because telling it apart would be a guess.
- Saved decisions stay on this device, also when their thread is gone. **Customize → Backup** exports and imports them, apart from the settings, and lists any whose project T3 no longer has.
- They follow a repository to another machine, and a thread to another project. A thread in a window of its own has no button.
- T3 keeps the answers inside each thread, so the first look at a large project takes a while. Foyer reads one thread at a time while the panel is open, and remembers the answers on this device.
- Written questions come from the last paragraph of a reply. Offers of more help do not count.
- The same file warning watches the open thread and up to 24 of its subagents. It leaves out changes it can only guess from a shell command.
- A web page inside T3 keeps its pixels to itself, so a box on one sends its position and your note without a cut-out.
- Changes in a document show in T3's rendered view, which the eye button opens. They come from the edits T3 has loaded for the thread, so they also work in a folder without Git. An edit made by a shell command is not among them.
- T3's **Settings → Integrations** holds the browser profiles, and each has cookies and logins of its own. A link opened in Incognito stays out of T3's list of visited pages.
- A change is only offered while the lines right around it are still as the agent left them, on the line where the recorded edits put it. If something else moved it, there has to be enough text around it that stands nowhere else in the file. Otherwise Undo could hit a place that only looks the same.
- Undo saves nothing if the file changed in the meantime. It loads the new text instead.

## Live activity

A panel beside the chat that follows the open thread. Open it from the header or with ⌘⌥Y. It stays open from thread to thread, and in a narrow window it lies over the conversation.

| View | What it shows |
| --- | --- |
| Files | The project's folders. The file the agent is on moves and says what is happening, such as **Editing**. What it just finished stays lit for ten seconds. **Follow** opens the folders the agent goes to with `cd`, and the ones on the way to a file, and closes them ten seconds later. Folders you open stay open |
| Touched | Every file of the thread, newest first. Click one for its history |
| Log | Every step with its time. Click one to open the file in T3's panel |
| Git | The Git commands the agent ran, and in which folder |

T3's own Diff panel shows what each turn changed, line by line.

What to know about it:

- A question mark, as in **Read?**, means it was worked out from a shell command.
- **Changed** means Git sees a change that no step names, as after a script or `git apply`. It can also be your own work or another agent's. The panel looks at the project and at up to six repositories the agent worked in, and the mark goes away once the change is committed.
- Work outside the project counts as well. Files shows a section for each repository or folder the agent went to or changed something in, and the other views give the full path. T3 opens those files, but does not edit them.
- Shell commands are read one by one, also when they are joined, piped or spread over several lines. Failed commands are left out, and so is what stands inside loops and conditions or needs a file pattern, because nobody can say for certain what they did.
- Command output, file contents and Git arguments such as commit messages never show up here.
- T3 sends only the latest part of a long thread. **Include more** fetches the rest.
- For a thread in its own worktree, it shows that worktree.
- To search inside files, use T3's own search with ⌘⇧F.

## Sidebar

| Part | What it does |
| --- | --- |
| Navigation | Links to pages, projects, notes folders or web addresses. **Customize Foyer** below them opens the settings, and stays when this is off |
| More tools | Items marked **In More** under **Customize → Sidebar items**. No switch |
| Categories | Group your projects, and see the threads of one group at a time. The name of the category is the title of the list. Click it for all names and **New category**, or hold the mouse button, slide to a name and let go. Drag a name to move it, or press ⌥ and an arrow key. Right-click it to rename it, give it an icon or a colour, or remove it |
| Category dots | One dot for each category in their order, with a ring for All. Point at one to read its name and click to go there. An amber dot has a thread that waits for you. With fewer than three places to go there are no dots. Part of Categories, no switch |
| Swipe between categories | Two fingers sideways on the sidebar go to the next category, like workspaces in a browser. ⌘⌥[ and ⌘⌥] do the same |
| Add projects | The plus in a category lists all your projects, to tick in or out. **New project** opens T3's own dialog for a folder, a new folder or a Git address, and the project then joins the category. Part of Categories, no switch |
| Routed | Threads that an agent or a schedule started |
| Next waiting thread | The button beside Open Loops, and ⌘⌥J, go to the next thread that waits for your answer |
| Sidebar tint | Soft colour from the theme |

A category sets T3's own project filter, so the threads are T3's own rows. With one project in the category, a new thread starts there. With more, T3 asks for the project. A thread you open from elsewhere joins the list, and a click on the category takes it out again.

T3 only notifies you about projects in its filter. Foyer therefore says at the right of the title when a thread outside waits for you, such as **1 in Work**. A click goes there.

## Pages

| Page | What it shows |
| --- | --- |
| Project | Next step, **Draft a plan**, recent conversations and context |
| Open Loops | What waits for you, what stopped early, what to review, what is running. Workflow runs that ask a question or are paused wait for you, and the others are listed as running. A run's step that waits for your approval or answer shows as a thread, here, on Home and in the sidebar count |
| Library | A folder of Markdown notes as a tree |

![A project page](images/project.jpg)

![The library](images/library.jpg)

## Fleet

Every thread on one canvas, across all your machines. Open it from the sidebar or with ⌘⌥K.

![The fleet canvas](images/fleet.jpg)

| Part | What it does | Switch |
| --- | --- | --- |
| Cards | Status, project, model and news for each thread, linked to its machine, parent and subagents | Fleet |
| Quick view | Click a card to read and reply, then go back to the canvas. ⌘N starts a new session | Fleet |
| Projects, Home, Live, 7d | Group the cards, or choose which ones show | Fleet |
| Shelf | The open threads you hid from the canvas. Click one to read it, or drag it back | Fleet |
| Git changes | What a thread changed | Fleet |
| Merging | Brings a thread's worktree back into its branch | Terminals and machine checks |
| Notes and web previews | Right-click the canvas to add them. A card has its own | Fleet |
| Usage | What is left of each provider account's limits. Activity and costs are on T3's own page, one click away | Fleet |
| Chats inside cards | Drag a card's corner until the whole conversation fits | Chats inside cards |
| Drawing | Pen, highlighter, shapes, text, sticky notes, pictures and arrows that follow a thread. **To agent** attaches a drawing to a draft | Drawing |
| Terminals | A shell in a project folder on any machine | Terminals and machine checks |
| Machines | Load of each machine | Fleet |
| Busiest programs | What keeps a machine busy, on macOS and Linux | Terminals and machine checks |
| Screens | The browser tabs, phones and simulators a thread uses | Browser and device screens |

What to know about it:

- It follows your T3 theme: its colours, its picture, and the colours T3's sidebar gives each status.
- Two fingers move the canvas and a pinch zooms. A mouse wheel zooms, and Space with a drag moves.
- Escape closes one thing at a time. In the quick view it never stops the agent.
- An enlarged terminal or device takes Escape for itself, so Shift Escape makes it small again.
- The notes, drawings and layout stay on this device. A canvas from an earlier version of Foyer opens as it was.
- The canvas counts saved items that it cannot show, and keeps them.

## Themes

`foyer themes install` adds four themes to T3 Code, each with a light and a dark side. **Customize → Look** sets a theme, and Home goes back to **Suggested**, which shows the wallpaper of that theme. They are ordinary T3 themes, so they also work without Foyer.

| Theme | Wallpaper |
| --- | --- |
| Foyer | Harbor |
| Foyer Coast | Coast |
| Foyer Valley | Valley |
| Foyer Orbit | Orbit |

[See each theme, light and dark](../README.md#themes)

**One set of icons** draws T3's own icons in the same style as Foyer's. An icon that a T3 release adds keeps T3's drawing until it has a match.

Foyer follows any other theme as well. It takes its colours from the theme, and corrects text that would be too faint to read. A theme can also name its own accents for Foyer in its CSS:

- `--foyer-glow-1` to `--foyer-glow-5` colour the sidebar glow from top to bottom
- `--foyer-ribbon-1` to `--foyer-ribbon-3` colour the bars and the current sidebar item

## Good to know

- **Swarm** adds instructions to your message that tell one agent to split the work between subagents. How well it splits depends on the agent.
- **Compare** opens T3's list of models. Click each one you want, and click it again to leave it out. T3 then starts a background thread for each, in a worktree of its own, so it needs a new thread in a Git project.
- **Workflows** hides the sidebar while it is open. That is T3's own behaviour.
