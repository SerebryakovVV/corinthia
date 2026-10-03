
    // name: String,
    // description: Option<String>,
    // parent_id: Option<i64>,
    // deadline: Option<i64>

import { invoke } from "@tauri-apps/api/core";
import { useState } from "react"
import { useMainStore } from "./store";

export default function AddTaskScreen() {

  const [formName, setFormName] = useState("");
  const [formDescription, setFormDescription] = useState("");

  const newTaskParentId = useMainStore(state => state.newTaskParentId)
  const newTaskParentName = useMainStore(state => state.newTaskParentName)
  const setIsAdding = useMainStore(state => state.setIsAdding)
  const setTasksChangeBeenHandled = useMainStore(state => state.setTasksChangeBeenHandled)

  const handleAdd = async () => {
    try {
      invoke("add_task", {
        name: formName, 
        description: formDescription, 
        parentId: newTaskParentId,
        deadline: null})
      setIsAdding(false)
      setTasksChangeBeenHandled(false)
    } catch (e) {
      console.log(e)
    }
  }

  return(
    <div>
      <div>Adding to <i>{newTaskParentName}</i></div>
      <div>with ParentId: {newTaskParentId ? newTaskParentId : "null"}</div>
      <div>// make it so clicking on a task sets the newTaskParentId</div>
      <input
        type="text" 
        placeholder="Name"
        value={formName}
        onChange={(e)=>setFormName(e.target.value)} />
      <input   
        type="text" 
        placeholder="Description"
        value={formDescription}
        onChange={(e)=>setFormDescription(e.target.value)} />
      <br />
      <button onClick={handleAdd}>add</button>
    </div>
  )
}







