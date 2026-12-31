import { registerHooks } from "node:module";

registerHooks({
  resolve(name, context, next) {
    if (context.parentURL?.split("?")[0].endsWith(".ts") && /^\.{1,2}\//.test(name) && !name.endsWith(".ts")) {
      return next(name + ".ts", context);
    }
    return next(name, context);
  },
});
