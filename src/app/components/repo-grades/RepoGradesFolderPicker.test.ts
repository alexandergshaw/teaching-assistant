import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import RepoGradesFolderPicker from "./RepoGradesFolderPicker";
import { ALL_FOLDERS } from "./repoGradesFolderSelection";

const folder = "assignments/advanced_software_engineering_module_14";
const census = { scannedRepos: 11, unknownRepos: 3 };

function markup(selectedFolder: string) {
  return renderToStaticMarkup(createElement(RepoGradesFolderPicker, {
    folderOptions: [{ folder, presentIn: 6 }],
    folderCensus: census,
    selectedFolder,
    onSelectedFolderChange: () => undefined,
    folderDropNotice: null,
  }));
}

it("renders the full chosen folder summary as a wrapping labelled combobox", () => {
  const html = markup(folder);
  expect(html).toMatch(/<label[^>]*id="repo-grades-folder-label"[^>]*>Assignment folder to grade<\/label>/);
  expect(html).toMatch(/role="combobox"[^>]*aria-labelledby="repo-grades-folder-label"[^>]*id="repo-grades-folder"/);
  expect(html).toContain("advanced_software_engineering_module_14 - in 6 of 11 repos (2 without it; 3 could not be read)");
  expect(html).toContain(`value="${folder}"`);
  expect(html).toMatch(/<div[^>]*(?=role="combobox")[^>]*style="white-space:normal;text-overflow:clip;overflow-wrap:anywhere"/);
});

it("clearly labels the unfiltered selection and keeps the exact scope sentinel", () => {
  const html = markup(ALL_FOLDERS);
  expect(html).toContain(">All folders</div>");
  expect(html).toContain(`value="${ALL_FOLDERS}"`);
});
