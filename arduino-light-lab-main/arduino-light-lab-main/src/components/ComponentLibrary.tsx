import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Plus, Search, X } from "lucide-react";
import { COMPONENT_DATA, getComponentIcon } from "@/config/componentsData";
import { toast } from "sonner";

interface ComponentLibraryProps {
  onClose: () => void;
  onAddComponent?: (componentId: string) => void;
}

const categories = [
  { id: "all", label: "All components" },
  { id: "boards", label: "Boards" },
  { id: "sensors", label: "Sensors" },
  { id: "displays", label: "Displays" },
  { id: "actuators", label: "Motors & actuators" },
  { id: "communication", label: "Communication" },
  { id: "modules", label: "Modules" },
  { id: "chamber", label: "Chamber" },
  { id: "basic", label: "Basic components" },
];

export const ComponentLibrary = ({ onClose, onAddComponent }: ComponentLibraryProps) => {
  const [category, setCategory] = useState("all");
  const [query, setQuery] = useState("");
  const normalizedQuery = query.trim().toLowerCase();
  const filteredComponents = COMPONENT_DATA.filter((component) => {
    const matchesCategory = category === "all" || component.category === category;
    const matchesQuery = !normalizedQuery ||
      `${component.name} ${component.description} ${component.category}`.toLowerCase().includes(normalizedQuery);
    return matchesCategory && matchesQuery;
  });

  const addComponent = (componentId: string, componentName: string) => {
    onAddComponent?.(componentId);
    toast.success(`${componentName} added to canvas`);
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden bg-card">
      <header className="flex shrink-0 items-center justify-between border-b px-5 py-4">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Parts catalog</p>
          <div className="mt-1 flex items-baseline gap-2">
            <h2 className="text-lg font-semibold">Components</h2>
            <span className="text-xs text-muted-foreground">{COMPONENT_DATA.length} available</span>
          </div>
        </div>
        <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close component library" className="shrink-0 rounded-lg">
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div className="shrink-0 space-y-3 border-b bg-muted/20 px-4 py-4">
        <label htmlFor="component-search" className="sr-only">Search components</label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            id="component-search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search parts by name or type"
            className="h-10 rounded-lg bg-background pl-9"
          />
        </div>
        <div className="flex items-center gap-3">
          <label htmlFor="component-category" className="shrink-0 text-xs font-medium text-muted-foreground">Category</label>
          <select
            id="component-category"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
            className="h-9 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {categories.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
          <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
            {filteredComponents.length} {filteredComponents.length === 1 ? "part" : "parts"}
          </span>
        </div>
        <p className="text-xs text-muted-foreground">Click a part to add it, or drag it onto the canvas.</p>
      </div>

      <ScrollArea className="min-h-0 flex-1 px-4">
        {filteredComponents.length ? (
          <div className="space-y-2 py-3">
            {filteredComponents.map((component) => {
              const Icon = getComponentIcon(component.id);
              return (
                <button
                  key={component.id}
                  type="button"
                  className="group flex w-full cursor-grab items-center gap-3 rounded-xl border bg-background p-3 text-left transition-colors active:cursor-grabbing active:scale-[0.99] hover:border-primary/40 hover:bg-accent/30"
                  onClick={() => addComponent(component.id, component.name)}
                  draggable
                  onDragStart={(event) => {
                    event.dataTransfer.setData("componentId", component.id);
                    event.dataTransfer.effectAllowed = "copy";
                  }}
                  title={`Add ${component.name} to the canvas`}
                >
                  <span className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border bg-gradient-to-br from-background to-muted/70 p-1.5 text-primary shadow-sm transition-colors group-hover:border-primary/40">
                    <Icon className="h-5 w-5" />
                    {component.imagePath && (
                      <img
                        src={component.imagePath}
                        alt=""
                        draggable={false}
                        loading="lazy"
                        className="absolute inset-1 h-[calc(100%-0.5rem)] w-[calc(100%-0.5rem)] object-contain drop-shadow-sm"
                        onError={(event) => { event.currentTarget.style.display = "none"; }}
                      />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-foreground">{component.name}</span>
                    <span className="mt-0.5 block truncate text-xs text-muted-foreground">{component.description}</span>
                    <span className="mt-1 block text-[10px] font-medium uppercase tracking-wide text-primary/75">{component.category}</span>
                  </span>
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors group-hover:bg-primary/10 group-hover:text-primary" aria-hidden="true">
                    <Plus className="h-4 w-4" />
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex h-full min-h-48 flex-col items-center justify-center px-6 text-center">
            <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Search className="h-5 w-5" />
            </div>
            <p className="font-medium">No matching components</p>
            <p className="mt-1 text-sm text-muted-foreground">Try another search or category.</p>
            <Button variant="ghost" size="sm" className="mt-3" onClick={() => { setQuery(""); setCategory("all"); }}>
              Clear filters
            </Button>
          </div>
        )}
      </ScrollArea>
    </div>
  );
};
