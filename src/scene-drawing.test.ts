import { describe, expect, it } from "vitest";
import { castPrompt, drawStyle, pickActing, readCast, scenePlan, sceneText } from "./scene-drawing.js";

const LOCK = "PROMPT GỐC KHÓA NÉT. KHÓA NHÂN VẬT: Nam 18 tuổi, người gầy, tóc đen ngắn. Bà Lan khoảng 48 tuổi, tóc búi thấp. Bảo 18 tuổi, cao hơn Nam. Chỉ thay đổi bối cảnh.";
const scene = (n: number, text: string) => `${LOCK}\n\nMÔ TẢ CẢNH ${n} — ${text}`;
const cast = readCast([scene(1, "Nam đứng trước cổng trường.")]), style = drawStyle(null);
const names = (text: string) => scenePlan(scene(1, text), cast, style).people.map((p) => p.name);

describe("scene drawing reads the script", () => {
  it("finds the cast with their looks", () => {
    expect(cast.map((p) => p.name)).toEqual(["Nam", "Bà Lan", "Bảo"]);
    expect(cast[0].look).toContain("người gầy");
  });
  it("only counts people of the scene itself, not of the locked part", () => {
    expect(names("Trung cảnh Nam ngồi bên bàn, cúi đầu.")).toEqual(["Nam"]);
    expect(names("Toàn cảnh sân trường vắng.")).toEqual([]);
  });
  it("knows the owner of the room from a pronoun", () => {
    expect(names("Toàn cảnh phòng Nam buổi tối, cậu ngồi ở bàn học.")).toEqual(["Nam"]);
  });
  it("a look that names another person does not draw that person's look inside it", () => {
    const { text } = scenePlan(scene(1, "Bảo ngồi trái, Nam đứng phải."), cast, style);
    expect(text.match(/người trong ảnh 1/g)).toHaveLength(1);
    expect(text.match(/người trong ảnh 2/g)).toHaveLength(1);
  });
  it("a phone close-up is drawn without people and is never picked to move", () => {
    const phone = scenePlan(scene(1, "Cận cảnh màn hình điện thoại trong tay Nam, mặt Nam mờ ở hậu cảnh."), cast, style);
    expect(phone.people).toEqual([]);
    expect(phone.alone).toBe(false);
  });
  it("words to show are printed by the app, not asked from the drawing model", () => {
    const p = scenePlan(scene(1, "Cận cảnh tờ thông báo ghi “Đang chờ kết luận”."), cast, style);
    expect(p.labels).toEqual(["Đang chờ kết luận"]);
    expect(p.text).not.toContain("Đang chờ kết luận");
  });
  it("a description the owner rewrote is used as it is, without the locked part", () => {
    const plan = scenePlan("Trung cảnh Nam ngồi cạnh Bà Lan.", cast, style);
    expect(plan.people.map((p) => p.name)).toEqual(["Nam", "Bà Lan"]);
    expect(sceneText(scene(3, "Nam đứng bên trái."))).toBe("Nam đứng bên trái.");
  });
  it("knows how many people must be in the picture, and gives up on crowds", () => {
    const count = (text: string) => scenePlan(scene(1, text), cast, style).count;
    expect(count("Trung cảnh ba người quanh ghế đá: Nam ngồi trái, Bà Lan ngồi phải, Bảo đứng nói.")).toBe(3);
    expect(count("Trung cảnh Nam và Bảo ngồi cạnh nhau.")).toBe(2);
    expect(count("Toàn cảnh sân trường, Nam đứng giữa nhóm học sinh.")).toBe(0);
    expect(count("Trung cảnh ba người bên bàn, Nam ngồi trái.")).toBe(0);
  });
  it("two or more people: another wording is ready for the redraw", () => {
    expect(scenePlan(scene(1, "Nam và Bảo ngồi cạnh nhau."), cast, style).others[0]).toContain("exactly 2 people");
    expect(scenePlan(scene(1, "Nam ngồi một mình."), cast, style).others).toEqual([]);
  });
  it("older people are asked for as older", () => {
    expect(castPrompt(cast[1], style)).toContain("middle-aged");
    expect(castPrompt(cast[0], style)).not.toContain("middle-aged");
  });
  it("no moving scenes when none are asked for", () => {
    const plan = scenePlan(scene(1, "Trung cận cảnh Nam nói."), cast, style);
    expect(pickActing([{ visual: "", voice: "x" }], [plan], 0).size).toBe(0);
  });
});
