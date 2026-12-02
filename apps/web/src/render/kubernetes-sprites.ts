// The Kubernetes sprite names for the icon picker, read from the bundled stdlib file (see stdlib/kubernetes/README.md).
// Pure parsing plus one lazy load through the include library; nothing here touches the network.
import { loadBundledLibraryFile } from "./include-library";

/** The picker's set id for the Kubernetes sprites. */
export const KUBERNETES_SET = "kubernetes";

/** The file the picker includes by default: unlabeled sprites at 25 percent, the smallest (about 17 KB). */
export const KUBERNETES_DEFAULT_INCLUDE = "kubernetes/k8s-sprites-unlabeled-25pct";

/** True when an angled include target (the text between `<` and `>`) is one of the Kubernetes sprite files. */
export function isKubernetesSpriteTarget(target: string): boolean {
  return target.trim().toLowerCase().startsWith("kubernetes/k8s-sprites-");
}

/** What each sprite stands for, used as the label of the new element and as extra search words. */
export const KUBERNETES_LABELS: Readonly<Record<string, string>> = {
  master: "Control plane",
  etcd: "etcd",
  node: "Node",
  group: "Group",
  sa: "Service account",
  user: "User",
  pv: "Persistent volume",
  job: "Job",
  pod: "Pod",
  crb: "Cluster role binding",
  sts: "StatefulSet",
  ing: "Ingress",
  role: "Role",
  cm: "ConfigMap",
  netpol: "Network policy",
  ns: "Namespace",
  secret: "Secret",
  quota: "Resource quota",
  rb: "Role binding",
  ep: "Endpoints",
  pvc: "Persistent volume claim",
  c_role: "Cluster role",
  cronjob: "CronJob",
  ds: "DaemonSet",
  sc: "Storage class",
  svc: "Service",
  deploy: "Deployment",
  crd: "Custom resource definition",
  hpa: "Horizontal pod autoscaler",
  psp: "Pod security policy",
  vol: "Volume",
  rs: "ReplicaSet",
  limits: "Limit range",
};

export interface KubernetesSprite {
  /** The name without the `$`, as in `<$pod>`. */
  name: string;
  width: number;
  height: number;
  /** The sprite's `z` data, rows joined. */
  z: string;
}

/** The `sprite $name [WxH/16z] {` blocks of a stdlib file. Lines that are not a block are ignored. */
export function parseKubernetesSprites(text: string): KubernetesSprite[] {
  const sprites: KubernetesSprite[] = [];
  let current: { name: string; width: number; height: number; rows: string[] } | undefined;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (current) {
      if (line === "}") {
        sprites.push({ name: current.name, width: current.width, height: current.height, z: current.rows.join("") });
        current = undefined;
      } else current.rows.push(line);
      continue;
    }
    if (!line.startsWith("sprite $")) continue;
    const open = line.indexOf("[");
    const cross = line.indexOf("x", open);
    const slash = line.indexOf("/", open);
    if (open < 0 || cross < 0 || slash < cross || !line.endsWith("{") || !line.slice(slash).startsWith("/16z]"))
      continue;
    const name = line.slice("sprite $".length, open).trim();
    const width = Number(line.slice(open + 1, cross));
    const height = Number(line.slice(cross + 1, slash));
    if (name && Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0)
      current = { name, width, height, rows: [] };
  }
  return sprites;
}

let sprites: Promise<KubernetesSprite[]> | undefined;

/** The sprites of the default file, loaded once on demand. */
export function loadKubernetesSprites(): Promise<KubernetesSprite[]> {
  sprites ??= loadBundledLibraryFile(`${KUBERNETES_DEFAULT_INCLUDE}.puml`)
    .then((text) => (text === undefined ? [] : parseKubernetesSprites(text)))
    .catch(() => {
      sprites = undefined;
      return [];
    });
  return sprites;
}
