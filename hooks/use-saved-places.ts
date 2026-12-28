"use client";
import {useCallback,useEffect,useRef,useState} from "react";
import {
  SAVED_PLACES_KEY,placeKey,readSavedPlaces,rememberPlace,type SavedPlaces,
} from "@/lib/commute-storage";
import type {Place} from "@/lib/commute";

type Update=(current:SavedPlaces)=>SavedPlaces;
const read=()=>readSavedPlaces(localStorage.getItem(SAVED_PLACES_KEY));

export function useSavedPlaces(){
  const [places,setPlaces]=useState<SavedPlaces>({recent:[],favorites:[]});
  const [failed,setFailed]=useState(false);
  const memory=useRef(places);
  const unsaved=useRef<Update[]>([]);
  const display=useCallback((value:SavedPlaces)=>{
    memory.current=value;
    setPlaces(value);
  },[]);
  useEffect(()=>{
    function sync(event?:StorageEvent){
      if(event && event.key!==null && event.key!==SAVED_PLACES_KEY)return;
      try {display(unsaved.current.reduce((state,edit)=>edit(state),read()));}
      catch {setFailed(true);}
    }
    sync();
    window.addEventListener("storage",sync);
    return ()=>window.removeEventListener("storage",sync);
  },[display]);

  // Apply each intent to the latest snapshot, never to the tab's startup snapshot.
  const update=useCallback((edit:Update)=>{
    const commit=()=>{
      try{
        const next=edit(unsaved.current.reduce((state,apply)=>apply(state),read()));
        localStorage.setItem(SAVED_PLACES_KEY,JSON.stringify({version:1,...next}));
        unsaved.current=[];
        display(next);
        setFailed(false);
      }catch{
        unsaved.current.push(edit);
        display(edit(memory.current));
        setFailed(true);
      }
    };
    if(navigator.locks)void navigator.locks.request(SAVED_PLACES_KEY,commit).catch(commit);
    else commit();
  },[display]);

  function favorite(place:Place){
    const key=placeKey(place);
    const remove=places.favorites.some(p=>placeKey(p)===key);
    update(current=>{
      const rest=current.favorites.filter(p=>placeKey(p)!==key);
      return {...current,favorites:remove?rest:[place,...rest]};
    });
  }
  return {...places,failed,favorite,retry:()=>update(state=>state),
    remember:(place:Place)=>update(state=>({...state,recent:rememberPlace(state.recent,place)})),
    clear:()=>update(state=>({...state,recent:[]})),
    restore:(recent:Place[])=>update(state=>({...state,recent:state.recent.reduceRight(rememberPlace,recent)})),
  };
}
