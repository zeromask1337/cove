(function () {
'use strict';
const rootId = 'root';
const folders = {videos:'videos', photos:'photos'};
const media = name => window.coveMedia?.[name] || 'media/'+name;
const clip = 'sunset.webm';
const videos = [
  ['bay','After Hours',2025,8],
  ['summit','Above the Clouds',2026,0],
  ['dune','Desert Roads',2024,0],
  ['surf','Pacific Break',2026,12],
  ['green','The Highlands',2025,0],
  ['night','Tokyo Lights',2025,0]
].map(([id,title,year,at])=>({
  id, parentId:folders.videos, type:'video', title, year, at, seconds:36,
  poster:media(id+'.webp'), src:media(clip), filename:clip, quality:'360p', description:'Silent sample'
}));
const photos = [
  ['cliff','Across the lake',8,'5.6 MB'],['car','Pine forest',9,'4.1 MB'],
  ['hike','Along the ridge',10,'6.3 MB'],['ice','The jetty',11,'4.7 MB'],
  ['camper','Base camp',12,'3.6 MB'],['river','Last light',13,'4.2 MB']
].map(([id,title,day,size],rank)=>{
  const src = media(id+'.webp');
  return {
    id, parentId:folders.photos, type:'photo', title, day, size, year:2026,
    poster:src, src, filename:'DSC_0'+(461+rank)+'.jpg', quality:'4032 × 3024'
  };
});
const entries = [
  {id:folders.videos, parentId:rootId, type:'folder', title:'Videos'},
  {id:folders.photos, parentId:rootId, type:'folder', title:'Photos'},
  ...videos, ...photos
];
window.coveSource = {
  id:'toshiba-demo', name:'Toshiba', detail:'via Keenetic · Demo', rootId, folders,
  list:parentId=>entries.filter(item=>item.parentId===parentId),
  favorites:['green','cliff','river']
};
})();
