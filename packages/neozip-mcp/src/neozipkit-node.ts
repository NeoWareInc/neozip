import * as neozipNode from "neozipkit/node";

type ZipkitNodeClass = new (...args: never[]) => InstanceType<
  typeof import("neozipkit/node").default
>;

function resolveZipkitNode(): ZipkitNodeClass {
  const d = neozipNode.default as ZipkitNodeClass | { default: ZipkitNodeClass };
  if (typeof d === "function") return d;
  if (d && typeof d.default === "function") return d.default;
  throw new Error("Could not resolve ZipkitNode from neozipkit/node");
}

export const ZipkitNode = resolveZipkitNode();
