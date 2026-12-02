export function memoryBucket(){
  const files=new Map();
  return {
    async put(key,bytes){files.set(key,bytes.slice());},
    async get(key){return files.has(key)?{body:files.get(key)}:null;}
  };
}
