// All of the live editor again with a backend from before tile_compile 6377fa2c, which neither knows of what its working
// copy is nor who saved last.
process.env.FAKE_EDITOR = "older";
await import("./editor.test.ts");
