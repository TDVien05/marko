import { useOutletContext } from "react-router-dom"
import type { ProjectContext } from "./components/ProjectLayout"

export const useProjectContext = () => useOutletContext<ProjectContext>().project
