# 家計簿データのバックアップと復旧

AWS Backupが、アプリで使用中のDynamoDBテーブル全体を、毎週月曜02:00（日本時間）から1時間の開始ウィンドウでバックアップします。復旧ポイントは同じAWSアカウントとリージョンの専用ボールトに90日間保存されます。チケット、タグ、集計メモ、設定、ユーザー、操作履歴など、テーブルにあるデータが対象です。SSM Parameter StoreのシークレットやLINE Developers側の設定は別途管理します。

復旧できる時点は、選んだバックアップの取得時点です。週次バックアップが毎回成功していても、直近の取得以降、最大で約1週間分の登録・更新が戻らない場合があります。バックアップが失敗した場合はこの期間が延びます。

## 導入と初回バックアップ

1. AWS Backupコンソールで本番のリージョン（通常は東京 `ap-northeast-1`）を選び、「設定」でDynamoDBが有効になっていることを確認します。
2. [READMEの更新デプロイ手順](../README.md#更新デプロイ)で `HouseholdBudgetStack` を更新します。前回と同じ `sessionSecret`、LINEエージェントのモード、モデルIDなどの設定を引き継ぎます。
3. CloudFormationのスタック出力で `DynamoDbTableName` と `BackupVaultName` を控えます。AWS Backupの「バックアッププラン」で `household-ledger-weekly` を開き、対象が現在のテーブル1つであることと、週次スケジュールを確認します。
4. 次の月曜を待たずに初回の復旧ポイントを作る場合は、AWS Backupダッシュボードで「オンデマンドバックアップを作成」を選びます。リソースタイプに **DynamoDB**、リソースに `DynamoDbTableName` のテーブル、ボールトに `BackupVaultName`、保持期間に **90日** を指定します。IAMロールは **Default role**（`AWSBackupDefaultServiceRole`）またはバックアップ権限を持つ承認済みのロールを選び、バックアップを作成します。デフォルトロールが未作成の場合は、IAMロールを作成・引き渡せる権限でコンソールから作成できます。
5. AWS Backupの「ジョブ」で状態が `COMPLETED` になり、ボールトに対象テーブルの復旧ポイントが表示されることを確認します。オンデマンドで取得した場合も、最初の月曜の実行後にプランからの自動取得が `COMPLETED` になったことを確認します。

以降はボールトで直近の復旧ポイントの日時を確認します。予定時刻から開始ウィンドウを過ぎてもジョブが見つからない場合は、プランの対象リソースとリージョンを確認します。ジョブが `FAILED` または `EXPIRED` の場合は、ジョブの詳細に表示される理由を確認し、解消後にオンデマンドで取得します。

## 障害時の復旧

### 1. 復旧ポイントから別名のテーブルを作る

1. 復旧中は、利用者2人でWebとLINEからの登録・更新を一時停止します。CloudFormation出力の `DynamoDbTableName` を切り替え前のテーブル名として控えます。
2. 同じリージョンのAWS Backupで `BackupVaultName` のボールトを開き、対象テーブルの復旧ポイントを選びます。誤ってデータを削除・更新した場合は、その操作より前の取得時刻を選びます。
3. 「復元」を選び、新しいテーブル名（例 `household-budget-app-restore-20261227`）を指定します。復元ロールには **Default role**（`AWSBackupDefaultServiceRole`）または `AWSBackupServiceRolePolicyForRestores` 相当の権限を持つ承認済みのロールを選びます。暗号化は既存テーブルと同じくDynamoDB所有キーを使います。
4. AWS Backupの復元ジョブが `COMPLETED` になり、DynamoDBで新しいテーブルが `ACTIVE` になったことを確認します。DynamoDBコンソールでパーティションキーが `pk`（文字列）、ソートキーが `sk`（文字列）、容量モードがオンデマンドであることを確認します。いくつかのチケットや設定を照合し、復旧時点を決めます。旧テーブルは、取得時点以降の差分確認や切り戻し用に保管します。

### 2. アプリとバックアップの参照先を切り替える

[READMEの更新デプロイ手順](../README.md#更新デプロイ)で使うコマンドに `--parameters "HouseholdBudgetStack:RestoredTableName=$restoredTableName"` を追加します。`infra` ディレクトリで次のように実行します。`$previousCdkContext` には前回の `-c` 引数をすべて入れます。以下はルールモードの例です。Bedrockを利用中なら、現在のモード、モデルID、その他の設定を引き継ぎます。

```powershell
$restoredTableName = "household-budget-app-restore-20261227"
$previousCdkContext = @('-c', "sessionSecret=$sessionSecret", '-c', 'lineAgentMode=rules')
npx.cmd cdk deploy HouseholdBudgetStack --profile household-admin @previousCdkContext `
  --parameters "HouseholdBudgetStack:RestoredTableName=$restoredTableName"
```

このパラメーターで、Lambdaの参照先とIAMのテーブル権限、週次バックアップの対象が同じテーブルに切り替わります。以降のCDK更新では、既存のパラメーター値を引き継ぐ通常の設定（`--previous-parameters` の既定値 `true`）を使います。

### 3. 動作確認と切り戻し

1. CloudFormationの `DynamoDbTableName` が復元先に変わり、AWS Backupプランの割り当ても同じテーブルになったことを確認します。
2. Webでログインし、チケット・タグ・集計の内容を確認します。必要に応じてテスト用のチケットで登録と更新を試し、LINE連携を利用している場合はLINEからの参照も確認します。復旧ポイント以降の入力は旧テーブルや領収書と照合して補います。
3. 利用を再開し、[初回バックアップの手順](#導入と初回バックアップ)と同様に、復元先のオンデマンドバックアップを取得して完了を確認します。

切り戻しが必要で、切り替え前のテーブルが利用できる場合は、入力を再び止めてから `RestoredTableName` に切り替え前の `DynamoDbTableName` を指定して再デプロイします。切り替え後に追加したデータは、再デプロイの前に復元先から照合して再入力できるよう控えます。

AWS公式手順は[オンデマンドバックアップとスケジュール取得](https://docs.aws.amazon.com/amazondynamodb/latest/developerguide/CreateBackupAWS.html)、[DynamoDBの復元](https://docs.aws.amazon.com/aws-backup/latest/devguide/restoring-dynamodb.html)、[AWS Backupで使うIAMロール](https://docs.aws.amazon.com/aws-backup/latest/devguide/iam-service-roles.html)を参照してください。
