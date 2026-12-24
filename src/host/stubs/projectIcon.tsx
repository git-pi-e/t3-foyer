import type { ProjectIconComponent } from "../types";

export const ProjectIcon: ProjectIconComponent = ({ project, size }) => (
  <span className="foyer-project-icon foyer-monogram" style={{ width: size, height: size }}>
    {project.title.slice(0, 2).toUpperCase()}
  </span>
);
