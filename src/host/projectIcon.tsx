import { ProjectFavicon, type ProjectFaviconProject } from "~/components/ProjectFavicon";

import type { ProjectIconComponent } from "./types";

export const ProjectIcon: ProjectIconComponent = ({ project, size }) => (
  <span className="foyer-project-icon" style={{ width: size, height: size }}>
    <ProjectFavicon project={project.source as ProjectFaviconProject} className="size-full" />
  </span>
);
