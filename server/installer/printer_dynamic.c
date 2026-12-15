/* ESC/POS USB printer class 7. termux-usb supplies an authorized fd.
 * A successful bulk transfer is not proof of paper output. Never retry a
 * partially transmitted receipt automatically. No USB reset/detach. */
#include <libusb.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/stat.h>
#include <sys/file.h>
#include <unistd.h>
#ifndef TARS_PRINTER_DIR
#define TARS_PRINTER_DIR "TarsPOS"
#endif
int main(int argc,char **argv){
  if(argc!=2){fputs("Se requiere FD de termux-usb\n",stderr);return 2;}
  char *end=NULL;errno=0;long fd=strtol(argv[1],&end,10);
  if(errno||!end||*end||fd<0||fd>INT_MAX||fcntl((int)fd,F_GETFD)<0)return 2;
  const char *home=getenv("HOME");
  char file[4096];int n=home?snprintf(file,sizeof(file),"%s/" TARS_PRINTER_DIR "/receipt.bin",home):-1;
  if(n<0||(size_t)n>=sizeof(file))return 2;
  int input=open(file,O_RDONLY|O_CLOEXEC|O_NOFOLLOW);
  struct stat st;
  if(input<0||fstat(input,&st)||!S_ISREG(st.st_mode)||st.st_size<=0||st.st_size>1048576){if(input>=0)close(input);fputs("Recibo inválido\n",stderr);return 2;}
  /* Claim exactly once. Two callbacks opening the same inode cannot both send.
   * Unlink before USB transfer so the same file cannot be replayed on restart. */
  struct stat current;
  if(flock(input,LOCK_EX|LOCK_NB)||lstat(file,&current)||current.st_dev!=st.st_dev||current.st_ino!=st.st_ino||unlink(file)){
    close(input);fputs("Recibo ya reclamado o no disponible\n",stderr);return 2;
  }
  libusb_context *ctx=NULL;libusb_device_handle *handle=NULL;struct libusb_config_descriptor *config=NULL;
  int rc=1,claimed=-1,interface=-1,alt=0,matches=0;unsigned char ep=0;
  if(libusb_set_option(NULL,LIBUSB_OPTION_NO_DEVICE_DISCOVERY)<0||libusb_init(&ctx)<0)goto done;
  if(libusb_wrap_sys_device(ctx,(intptr_t)fd,&handle)<0)goto done;
  if(libusb_get_active_config_descriptor(libusb_get_device(handle),&config)<0)goto done;
  for(int i=0;i<config->bNumInterfaces;i++){
    const struct libusb_interface *it=&config->interface[i];
    for(int j=0;j<it->num_altsetting;j++){
      const struct libusb_interface_descriptor *a=&it->altsetting[j];
      if(a->bInterfaceClass!=LIBUSB_CLASS_PRINTER)continue;
      for(int k=0;k<a->bNumEndpoints;k++){
        const struct libusb_endpoint_descriptor *e=&a->endpoint[k];
        if((e->bmAttributes&LIBUSB_TRANSFER_TYPE_MASK)==LIBUSB_TRANSFER_TYPE_BULK&&
           (e->bEndpointAddress&LIBUSB_ENDPOINT_DIR_MASK)==LIBUSB_ENDPOINT_OUT){
          /* Prefer the first alternate setting on the same interface. */
          if(interface==a->bInterfaceNumber)continue;
          matches++;interface=a->bInterfaceNumber;alt=a->bAlternateSetting;ep=e->bEndpointAddress;
        }
      }
    }
  }
  if(matches!=1){fputs("No hay una única interfaz USB Printer Class compatible\n",stderr);goto done;}
  if(libusb_claim_interface(handle,interface)<0)goto done;
  claimed=interface;
  if(alt!=0&&libusb_set_interface_alt_setting(handle,interface,alt)<0)goto done;
  unsigned char buffer[16384];off_t left=st.st_size;
  while(left>0){
    size_t count=left<(off_t)sizeof(buffer)?(size_t)left:sizeof(buffer);
    ssize_t got=read(input,buffer,count);if(got<=0)goto done;
    int transferred=0;
    int err=libusb_bulk_transfer(handle,ep,buffer,(int)got,&transferred,4000);
    if(err<0||transferred!=got){fputs("Transferencia incompleta: revisar papel antes de reimprimir\n",stderr);goto done;}
    left-=got;
  }
  rc=0;
done:
  if(claimed>=0)libusb_release_interface(handle,claimed);
  if(config)libusb_free_config_descriptor(config);
  if(handle)libusb_close(handle);
  if(ctx)libusb_exit(ctx);
  close(input);
  if(rc==0)puts("ENVIO USB EXITOSO");
  else fputs("Impresión USB no confirmada\n",stderr);
  return rc;
}
