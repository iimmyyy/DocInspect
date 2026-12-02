declare module "clipper-lib" {
  const ClipperLib: {
    ClipperOffset: new () => {
      AddPath(
        path: { X: number; Y: number }[],
        join: number,
        end: number,
      ): void;
      Execute(out: { X: number; Y: number }[][], delta: number): void;
    };
    JoinType: { jtRound: number };
    EndType: { etClosedPolygon: number };
  };
  export default ClipperLib;
}
