import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {startWeb} from '../../../../deploy/web.mjs'
import {startAPI} from '../../../server/tests/process.mjs'

export async function startFixture(){
  const directory=mkdtempSync(join(tmpdir(),'plottery-pilot-'))
  const adminEmail='owner@example.test'
  const web=await startWeb({port:0,apiPort:0})
  const api=await startAPI({origin:new URL(web.url).origin,filename:join(directory,'access.sqlite')})
  web.setAPI(api.port)
  const {url}=web,mail=api.inbox
  let elapsed=0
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
  return {url,adminEmail,login,post,mail,advance(ms){elapsed+=ms;api.setTime(elapsed)},
    async close(){await web.close();await api.close();rmSync(directory,{recursive:true,force:true})}}
}
