// Proves that each stub can stand in for its capability.
import type * as Appearance from "../appearance";
import type * as Artifacts from "../artifacts";
import type * as Files from "../files";
import type * as Markdown from "../markdown";
import type * as Navigation from "../navigation";
import type * as ProjectIcon from "../projectIcon";
import type * as Projects from "../projects";
import type * as Providers from "../providers";
import type * as Schedules from "../schedules";
import type * as Themes from "../themes";
import type * as Threads from "../threads";

import * as appearance from "../stubs/appearance";
import * as artifacts from "../stubs/artifacts";
import * as files from "../stubs/files";
import * as markdown from "../stubs/markdown";
import * as navigation from "../stubs/navigation";
import * as projectIcon from "../stubs/projectIcon";
import * as projects from "../stubs/projects";
import * as providers from "../stubs/providers";
import * as schedules from "../stubs/schedules";
import * as themes from "../stubs/themes";
import * as threads from "../stubs/threads";

export const parity: [
  typeof Appearance,
  typeof Artifacts,
  typeof Files,
  typeof Markdown,
  typeof Navigation,
  typeof ProjectIcon,
  typeof Projects,
  typeof Providers,
  typeof Schedules,
  typeof Themes,
  typeof Threads,
] = [
  appearance,
  artifacts,
  files,
  markdown,
  navigation,
  projectIcon,
  projects,
  providers,
  schedules,
  themes,
  threads,
];
