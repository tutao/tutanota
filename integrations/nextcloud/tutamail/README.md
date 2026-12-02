# Tuta Mail

The official Tuta Mail App for Nextcloud!

It allows you to use the Tuta web client inside Nextcloud. Additionally, it offers a couple of integrations

## Tuta integrations with Nextcloud

Currently, there are two integrations with Nextcloud with more to come. You can

- save an attachment to your Nextcloud server
- generate a Nextcloud Talk room link in the location field of a Tuta calendar event.

These integrations work whether you use your Tuta account inside Nextcloud or on desktop/mobile/web.

In order to activate these integrations, you need to enable the Nextcloud plugin _from within your Tuta_ account:

- Go to Settings -> Plugins (Under Admin Settings)
- Enable the Nextcloud plugin
- Enter your Nextcloud URL and the folder name for saving attachments

## Setting up Nextcloud container for development

### Install Docker

1) for Debian 13 use: `sudo apt install docker.io docker-compose`
2) Add yourself to docker group: `sudo usermod -aG docker $USER`
3) Logout-Login or reboot. Run `groups` to make sure you are in the docker group
4) Start the docker daemon: `sudo systemctl start docker`

### Setup and configure the Nextcloud dev containers

1) Clone the official Nextcloud dev containers: `git clone https://github.com/nextcloud/nextcloud-docker-dev.git`
2) In `nextcloud-docker-dev` run the`./bootstart.sh` script.
3) In `docker-compose.yml` add these two lines under services>nextcloud>volumes, and make sure to replace
   `/path/to/tutanota/repository` with the correct path:
   ```yaml
       - '${HOME}/dev/repositories/tuta/clients/tutanota/integrations/nextcloud/tutamail:/var/www/html/apps/tutamail'
       - '${HOME}/dev/repositories/tuta/clients/tutanota/build/:/var/www/html/apps/tutamail/js'
   ```

   and under `services>nextcloud>environment` add:
   ```yaml
       TUTAO_NEXTCLOUD_DEV_SETUP: "1"
    ```
4) Start the Nextcloud container:
    * `docker compose up -d nextcloud` to start Nextcloud
    * `rm .env` and run `./bootstrap.sh` again if something goes wrong.
5) Visit `http://nextcloud.local` from your browser

## PHP IDE Setup (PhpStorm)

1. Make sure [docker_dev setup is up and running](#setting-up-nextcloud-container-for-development)
2. Add php interpreter from running `php-dev` container
    * Goto Settings > PHP > Composer
    * In execution section, Click the three-dot icon and a new dialog will appear to add a php cli interpreter
    * Add new interpreter from docker image: `ghcr.io/juliusknorr/nextcloud-dev-php82:latest`
    * Apply and close the interpreter dialog
3. Specify path to composer executable
    * In Settings > Php > Composer > Execution section,
    * Select `ghcr.io/juliusknorr/nextcloud-dev-php82:latest` from dropdown for CLI interpreter
    * Put `/usr/local/bin/composer` as the composer executable path

## Resources

### Documentation for developers:

- General documentation and tutorials: https://nextcloud.com/developer
- Technical documentation: https://docs.nextcloud.com/server/latest/developer_manual

### Help for developers:

- Official community chat: https://cloud.nextcloud.com/call/xs25tz5y
- Official community forum: https://help.nextcloud.com/c/dev/11
