const mode = process.argv[2];
if (mode === "badjson") { console.log("this is not json"); }
else if (mode === "badshape") { console.log(JSON.stringify({ hello: "world" })); }
else if (mode === "exit3") { console.error("boom"); process.exit(3); }
else if (mode === "hang") { setInterval(() => {}, 1000); }
