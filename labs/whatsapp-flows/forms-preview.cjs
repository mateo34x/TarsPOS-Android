'use strict';
const {startForms}=require('./forms.cjs');
(async()=>{
 const service=await startForms({port:Number(process.env.TARS_FORMS_PORT||8789)});
 console.log('TARS Forms · vista previa local · abre en el navegador del mismo Android:');
 console.log(service.url);
 process.once('SIGINT',()=>service.close());
 const data=await service.result;
 console.log(data?'OK · Dirección y barrio recibidos; datos de prueba no guardados.':'CERRADO · sin envío válido.');
 // Give the browser enough time to finish receiving the success page.
 setTimeout(()=>service.close(),1000);
})().catch(e=>{console.error('TARS Forms: '+e.message);process.exitCode=1;});
