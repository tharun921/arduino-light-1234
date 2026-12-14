export type WirePoint = { x: number; y: number };
export type WireObstacle = { left: number; top: number; right: number; bottom: number };
export type WireDirection = "left" | "right" | "top" | "bottom";

const directionVector: Record<WireDirection, WirePoint> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

function compact(points: WirePoint[]): WirePoint[] {
  const unique = points.filter((point, index) =>
    index === 0 || Math.abs(point.x - points[index - 1].x) > 0.01 ||
      Math.abs(point.y - points[index - 1].y) > 0.01
  );
  return unique.filter((point, index) => {
    if (index === 0 || index === unique.length - 1) return true;
    const before = unique[index - 1];
    const after = unique[index + 1];
    return Math.abs((point.x - before.x) * (after.y - point.y) -
      (point.y - before.y) * (after.x - point.x)) > 0.01;
  });
}

function intersects(a: WirePoint, b: WirePoint, box: WireObstacle): boolean {
  if (Math.abs(a.y - b.y) < 0.01) {
    return a.y > box.top && a.y < box.bottom &&
      Math.max(Math.min(a.x, b.x), box.left) < Math.min(Math.max(a.x, b.x), box.right);
  }
  if (Math.abs(a.x - b.x) < 0.01) {
    return a.x > box.left && a.x < box.right &&
      Math.max(Math.min(a.y, b.y), box.top) < Math.min(Math.max(a.y, b.y), box.bottom);
  }
  return false;
}

function routeCost(points: WirePoint[], obstacles: WireObstacle[]): number {
  let length = 0;
  let blocked = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    length += Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    if (obstacles.some(box => intersects(a, b, box))) blocked++;
  }
  const bends = Math.max(0, points.length - 2);
  return blocked * 100000 + length + bends * 24;
}

/** Builds a short orthogonal route, detouring around parts when a clear lane exists. */
export function routeWire(
  start: WirePoint,
  end: WirePoint,
  startDirection: WireDirection,
  endDirection: WireDirection,
  obstacles: WireObstacle[],
): WirePoint[] {
  const startVector = directionVector[startDirection];
  const endVector = directionVector[endDirection];
  const exitLength = 18;
  const from = { x: start.x + startVector.x * exitLength, y: start.y + startVector.y * exitLength };
  const to = { x: end.x + endVector.x * exitLength, y: end.y + endVector.y * exitLength };
  const xs = [from.x + (to.x - from.x) / 2, ...obstacles.flatMap(b => [b.left - 14, b.right + 14])];
  const ys = [from.y + (to.y - from.y) / 2, ...obstacles.flatMap(b => [b.top - 14, b.bottom + 14])];
  const candidates: WirePoint[][] = [
    [from, { x: to.x, y: from.y }, to],
    [from, { x: from.x, y: to.y }, to],
    ...xs.map(x => [from, { x, y: from.y }, { x, y: to.y }, to]),
    ...ys.map(y => [from, { x: from.x, y }, { x: to.x, y }, to]),
  ].map(compact);
  candidates.sort((a, b) => routeCost(a, obstacles) - routeCost(b, obstacles));
  return compact([start, ...candidates[0], end]);
}

/** Rounds wire corners while keeping the wire attached to its exact pin coordinates. */
export function roundedWirePath(points: WirePoint[], radius = 8): string {
  const route = compact(points);
  if (!route.length) return "";
  if (route.length === 1) return `M ${route[0].x} ${route[0].y}`;

  let path = `M ${route[0].x} ${route[0].y}`;
  for (let i = 1; i < route.length - 1; i++) {
    const previous = route[i - 1], corner = route[i], next = route[i + 1];
    const incoming = { x: corner.x - previous.x, y: corner.y - previous.y };
    const outgoing = { x: next.x - corner.x, y: next.y - corner.y };
    const inLength = Math.hypot(incoming.x, incoming.y);
    const outLength = Math.hypot(outgoing.x, outgoing.y);
    const r = Math.min(radius, inLength / 2, outLength / 2);
    if (r < 0.5) {
      path += ` L ${corner.x} ${corner.y}`;
      continue;
    }
    const before = { x: corner.x - incoming.x / inLength * r, y: corner.y - incoming.y / inLength * r };
    const after = { x: corner.x + outgoing.x / outLength * r, y: corner.y + outgoing.y / outLength * r };
    path += ` L ${before.x} ${before.y} Q ${corner.x} ${corner.y} ${after.x} ${after.y}`;
  }
  const last = route[route.length - 1];
  return path + ` L ${last.x} ${last.y}`;
}
