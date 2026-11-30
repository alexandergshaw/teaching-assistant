import React from "react";
import {createRoot} from "react-dom/client";
import {ThemeProvider} from "@mui/material/styles";
import theme from "../../src/app/theme";
import "../../src/app/globals.css";
import Grid from "../../src/app/components/repo-grades/RepoGradesGrid";
import {ALL_FOLDERS} from "../../src/app/components/repo-grades/repoGradesFolderSelection";
import styles from "../../src/app/components/repo-grades/repo-grades.module.css";
const cols=["module_14","module_13","module_12"].map(folder=>({folder,label:folder}));
const statuses=["succeeded","partial","no-submission","unknown",null];
const students=statuses.map((status,i)=>{
const name=["Avery Bennett","Blake Chen","Dana Ibrahim","Morgan Jones","Noor Patel"][i],repo="course/student-"+i;
const cells=new Map(cols.map(({folder})=>{const latest={status:status==="unknown" && folder==="module_12"?"claimed":status==="unknown" && folder==="module_13"?"failed":status,score:status==="succeeded"?91:null,generation:12,profileFingerprint:"b".repeat(64),commit:"a".repeat(40),sourceRef:"main",claimedAt:"2026-11-24T10:00:00Z",settledAt:"2026-11-24T10:02:00Z",feedback:status==="succeeded"?"The observer receives the event and updates both listeners.":"",feedback_sections:{improvements:"Check the second subscription."},rubric:[{area:"Implementation",score:"46/50",comment:"Both listeners receive the event."},{area:"Demonstration",score:"45/50",comment:"Test the second subscription."}]};return [folder,{saved:status?{latest,scored:status==="succeeded"?latest:null}:null,browser:folder==="module_14"?{scanRef:"main",scanCommit:"a".repeat(40)}:undefined,retained:[],automaticBlocks:[]}]}));
return {key:name,name,repos:[{name:repo,active:{repo,defaultBranch:"main",htmlUrl:"https://github.com/"+repo,cells:{}},cells}]};});
const reasons=new Map([["course/student-1",["A source file could not be read. Review the saved evidence."]],["course/student-3",["Outcome unknown. Verify the earlier attempt before retrying."]]]);
const opts={columns:[],rows:[],assignments:[],cellEdits:{},columnPosting:{},selected:new Set(),selectedGradeCells:new Set(),targetRequests:[],activeGradeCells:[],targetCourseId:"",selectedFolder:ALL_FOLDERS,sort:{field:"repo",direction:"asc"},resultColumns:cols,durableGradeAvailable:false,loading:false};
document.documentElement.dataset.theme="dark";
function Fixture(){const [filter,setFilter]=React.useState(false);return <ThemeProvider theme={theme} colorSchemeNode={null}><main style={{padding:"clamp(8px,2vw,32px)",maxWidth:"100%",minWidth:0}}><button onClick={()=>setFilter(!filter)} aria-pressed={filter}>Needs attention</button><section className={styles.stickyShell}><Grid {...opts} gradebookRows={filter?students.filter(s=>reasons.has(s.repos[0].name)):students} attentionReasons={reasons}/></section></main></ThemeProvider>}
createRoot(document.getElementById("root")).render(<Fixture/>);
