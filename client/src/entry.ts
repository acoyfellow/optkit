import { BrowserHost } from "@effect/ui/html";
import { Effect, Layer } from "effect";
import { FetchHttpClient } from "effect/http";
import { OptkitCommandsLive } from "./command";
import { flags, OptkitApp } from "./main";

const container = document.getElementById("root");

if (container !== null) {
  const Main = BrowserHost.mount(OptkitApp, flags, container).pipe(
    Layer.provide(OptkitCommandsLive.pipe(Layer.provide(FetchHttpClient.layer))),
  );
  Layer.launch(Main).pipe(Effect.runFork);
}
