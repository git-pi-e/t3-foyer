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
