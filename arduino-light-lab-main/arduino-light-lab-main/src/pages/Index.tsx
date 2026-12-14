import { useState } from "react";
import { useLocation } from "react-router-dom";
import { SimulationCanvas } from "@/components/SimulationCanvas";
import { RobotDesignWorkspace } from "@/components/RobotDesignWorkspace";
import { EnvironmentWorkspace } from "@/components/EnvironmentWorkspace";
import { EnvironmentCatalog } from "@/components/EnvironmentCatalog";
import NotFound from "@/pages/NotFound";

const Index = () => {
  const { pathname } = useLocation();
  const [workspaceMode, setWorkspaceMode] = useState<"design" | "circuit">(() =>
    localStorage.getItem("arduino-lab-workspace-mode") === "circuit" ? "circuit" : "design",
  );
  const openDesign = () => {
    localStorage.setItem("arduino-lab-workspace-mode", "design");
    setWorkspaceMode("design");
  };
  const openCircuit = () => {
    localStorage.setItem("arduino-lab-workspace-mode", "circuit");
    setWorkspaceMode("circuit");
  };
  const match = pathname.match(/^\/environment\/(soil-moisture|traffic|ultrasonic)\/?$/);
  const scene = match?.[1] as "soil-moisture" | "traffic" | "ultrasonic" | undefined;
  const isEnvironmentCatalog = pathname === "/environments" || pathname === "/environments/";
  const knownPath = pathname === "/" || !!scene || isEnvironmentCatalog;

  // Keep the editor mounted under these scene pages so its circuit and live
  // emulator remain intact while the user switches between views.
  return <>
    <div
      className={scene || isEnvironmentCatalog || !knownPath || workspaceMode === "design" ? "fixed inset-0 z-0" : undefined}
      style={scene || isEnvironmentCatalog || !knownPath || workspaceMode === "design" ? { visibility: "hidden", pointerEvents: "none" } : undefined}
      aria-hidden={scene || isEnvironmentCatalog || !knownPath || workspaceMode === "design" ? true : undefined}
    >
      <SimulationCanvas onOpenDesign={openDesign} />
    </div>
    {!scene && !isEnvironmentCatalog && knownPath && workspaceMode === "design" && <RobotDesignWorkspace onOpenCircuit={openCircuit} />}
    {scene && <EnvironmentWorkspace scene={scene} />}
    {isEnvironmentCatalog && <EnvironmentCatalog />}
    {!knownPath && <div className="fixed inset-0 z-50"><NotFound /></div>}
  </>;
};

export default Index;
