import "./net-guard.ts";
import "./style.css";
import { mount } from "./ui/shell.ts";

const root = document.querySelector("#app");
if (!root) throw new Error("Missing #app");
mount(root);
