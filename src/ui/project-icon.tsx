import { ProjectIcon as HostIcon } from "../host/projectIcon";
import { ProjectIcon as Monogram } from "../host/stubs/projectIcon";
import type { ProjectIconComponent } from "../host/types";
import { Boundary } from "../kernel/slot";

/** T3's own icon for a project, or its initials if T3's icon cannot be drawn. */
export const ProjectIcon: ProjectIconComponent = (props) => (
  <Boundary name="project icon" fallback={<Monogram {...props} />}>
    <HostIcon {...props} />
  </Boundary>
);
