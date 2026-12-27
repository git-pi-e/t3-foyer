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
| Composer colour strip | A band of the theme's accents under the composer. Off to begin with |
| Ask my brain | Starts a thread that answers from your notes. The plus saves a new note |
| Insight | One fact about your week. Click it for the next one |
| Inbox | Approvals, questions, failures and interruptions, with what is still running |
| Pick up where you left off | Finished threads to review, then recent projects with their next step |
| Activity bars | Active threads for each project, or [your own numbers](../README.md#your-own-numbers) |
| Trend lines | Threads for each model, or your own numbers |
| Scheduled tasks | What runs without you, with **Run now**. Off to begin with |
| Notes | A text box that stays on this device. Off to begin with |

## Header

| Part | What it does |
| --- | --- |
| Focus mode | Hides the cards and controls until you want them back |
| Wallpaper switcher | Your wallpapers, none, and add. You can drop an image on it |
| Decisions | Everything that waits for your answer, across projects |
| Artifacts | Files, plans, pages and pull requests a thread made |
| Loops | Scheduled tasks |
| Context | The project's guides, links and notes |

## Sidebar

| Part | What it does |
| --- | --- |
| Sidebar items | Links to pages, projects, notes folders or web addresses |
| More tools | Items marked **In More** |
| Categories | Group your projects, and list one group at a time |
| Routed | Threads that an agent or a schedule started |
| Agents & Functions | Your agents and active scheduled tasks |
| Status line | Issues and running threads. It opens Open Loops |
| Light and dark button | Switches T3's appearance |
| Glow | Soft colour from the theme |

## Pages

| Page | What it shows |
| --- | --- |
| Project | Next step, **Draft a plan**, recent conversations and context |
| Open Loops | What waits for you, what stopped early, what to review, what is running |
| Library | A folder of Markdown notes as a tree |

![A project page](images/project.jpg)

![The library](images/library.jpg)

## Fleet

Every thread on one canvas, across all your machines. Open it from the sidebar or with ⌘⌥K. It is [Fleet by Levi B](https://github.com/Lxvi101/t3-grid), running inside Foyer.

![The fleet canvas](images/fleet.jpg)

| Part | What it does | Switch |
| --- | --- | --- |
| Cards | Status, project, model and news for each thread, linked to its machine, parent and subagents | Fleet |
| Quick view | Click a card to read and reply, then go back to the canvas. ⌘N starts a new session | Fleet |
| Projects, Home, Live, 7d | Group the cards, or choose which ones show | Fleet |
| Git changes | What a thread changed, and merging its worktree | Fleet |
| Notes and web previews | Right-click the canvas to add them | Fleet |
| Usage | Each provider account's limits, and your recent activity | Fleet |
| Chats inside cards | Drag a card's corner until the whole conversation fits | Chats inside cards |
| Drawing | Pens, shapes, sticky notes and arrows that follow a thread. **To agent** attaches a drawing to a draft | Drawing |
| Terminals | A shell in a project folder on any machine | Terminals and machine checks |
| Machines | Load, busy processes, and an agent that cleans up | Terminals and machine checks |
| Screens | The browser tabs, phones and simulators a thread uses | Browser and device screens |

The notes, drawings and layout stay on this device. Foyer reads them from the same place as Fleet's own frontend, so a canvas you already have is still there.

What is different from Fleet's own frontend:

- It takes its colours from your T3 theme. Status colours stay the same in every theme.
- It updates with Foyer. Fleet's own updater downloads and runs a script, so it is left out.
- Clicking a file change inside a card's chat opens the thread. In Fleet it stops with an error.

## Themes

`node bin/foyer.mjs themes install` adds four themes to T3 Code, each with a light and a dark side. **Customize → Look** sets a theme and its wallpaper together. They are ordinary T3 themes, so they also work without Foyer.

| Theme | Wallpaper |
| --- | --- |
| Foyer | Harbor |
| Foyer Coast | Coast |
| Foyer Valley | Valley |
| Foyer Orbit | Orbit |

![Foyer in dark mode, Coast, Valley and Orbit](images/themes.jpg)

Foyer follows any other theme as well. It takes its colours from the theme, and corrects text that would be too faint to read. A theme can also name its own accents for Foyer in its CSS:

- `--foyer-glow-1` to `--foyer-glow-5` colour the sidebar glow from top to bottom
- `--foyer-ribbon-1` to `--foyer-ribbon-3` colour the bars and the current sidebar item

## Good to know

- **Swarm** adds instructions to your message that tell one agent to split the work between subagents. How well it splits depends on the agent.
- **Compare** needs a new thread, because T3 starts one background thread for each model.
- **Workflows** hides the sidebar while it is open. That is T3's own behaviour.
