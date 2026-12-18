import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {startPilot} from '../../server/pilot.mjs'

export async function startFixture(){
  const directory=mkdtempSync(join(tmpdir(),'plottery-pilot-'))
  const adminEmail='owner@example.test', mail=new Map()
  let elapsed=0
  const {url,close}=await startPilot({filename:join(directory,'access.sqlite'),adminEmail,
    now:()=>Date.now()+elapsed,sendCode:async({email,code})=>mail.set(email,code)})
  const post=async(page,path,data)=>{
    const response=await page.request.post(url+'api/'+path,{data,headers:{Origin:new URL(url).origin}})
    const value=await response.json()
    assert.ok(response.ok(),path+' '+JSON.stringify(value))
    return value
  }
  async function login(page,email){
    await post(page,'access/request',{email})
    return post(page,'access/verify',{email,code:mail.get(email)})
  }
  return {url,adminEmail,login,post,mail,advance(ms){elapsed+=ms},
    async close(){await close();rmSync(directory,{recursive:true,force:true})}}
}
