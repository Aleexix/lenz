import { describe, expect, it } from "vitest";
import { gitBashFrom, shellLaunch } from "./shells";

describe("shells", () => {
  it("encuentra Git Bash a partir de git.exe", () => {
    expect(gitBashFrom("C:\\Program Files\\Git\\cmd\\git.exe")).toBe(
      "C:\\Program Files\\Git\\bin\\bash.exe",
    );
    expect(gitBashFrom("C:\\Program Files\\Git\\mingw64\\bin\\git.exe")).toBe(
      "C:\\Program Files\\Git\\bin\\bash.exe",
    );
    expect(gitBashFrom(null)).toBeNull();
    expect(gitBashFrom("C:\\tools\\gitx.exe")).toBeNull();
  });

  it("arma el comando de cada shell solo si está instalada", () => {
    expect(shellLaunch("system", {})).toBeNull();
    expect(shellLaunch("cmd", { cmd: null })).toBeNull();
    expect(shellLaunch("powershell", { pwsh: null, powershell: "C:\\ps.exe" })).toEqual({
      command: ["C:\\ps.exe", "-NoLogo"],
      title: "powershell",
    });
    const bash = "C:\\Git\\bin\\bash.exe";
    expect(shellLaunch("gitbash", { git: "C:\\Git\\cmd\\git.exe", [bash]: bash })).toEqual({
      command: [bash, "--login", "-i"],
      title: "bash",
    });
    expect(shellLaunch("gitbash", { git: "C:\\Git\\cmd\\git.exe" })).toBeNull();
  });
});
