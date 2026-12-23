import { useSyncExternalStore, type ComponentProps } from "react";
import { lazyFeature } from "../lazy-feature";
import { requestedRepository, subscribeRepositoryRequest } from "../features/repository/repository-entry";

type HostProps = ComponentProps<typeof import("../features/repository/RepositoryHost").RepositoryHost>;
const RepositoryHost = lazyFeature<HostProps>(
  () => import("../features/repository/RepositoryHost").then((module) => ({ default: module.RepositoryHost })),
  "the repository workspace",
  { silent: true },
);

/** Loads the repository workspace once one is asked for, or the session has one. */
export function RepositorySlot(props: Omit<HostProps, "request">) {
  const request = useSyncExternalStore(subscribeRepositoryRequest, requestedRepository);
  return request || props.tabs.session.repository ? <RepositoryHost {...props} request={request} /> : null;
}
