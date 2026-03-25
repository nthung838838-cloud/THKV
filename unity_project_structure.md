# Cau truc du an Unity de xuat

## 1. Muc tieu

Cau truc du an can de:

- Tach ro gameplay, networking, UI va du lieu
- Tai su dung model giua offline mode va online mode
- De viet test cho engine va logic quan trong

## 2. Cau truc thu muc de xuat

```text
Assets/
  Scripts/
    Core/
      Models/
        BoardState.cs
        MoveData.cs
        PieceData.cs
        GameResult.cs
      Xiangqi/
        MoveValidator.cs
        MoveGenerator.cs
        CheckDetector.cs
        GameStateService.cs
      Utils/
        Logger.cs
        TimeProvider.cs

    Game/
      BoardManager.cs
      PieceView.cs
      GameManager.cs
      ReplayManager.cs

    Multiplayer/
      NetworkManager.cs
      SocketClient.cs
      MatchmakingService.cs
      RoomSessionController.cs
      MessageSerializer.cs

    AI/
      XiangqiAI.cs
      MinimaxSearch.cs
      EvaluationService.cs
      MoveOrdering.cs
      TimeManager.cs

    UI/
      MenuController.cs
      LobbyUI.cs
      GameUI.cs
      ProfileUI.cs
      ChestUI.cs
      ShopUI.cs

    Economy/
      ChestSystem.cs
      ShopSystem.cs
      SkinManager.cs
      RewardPresenter.cs

    Ads/
      AdManager.cs
      RewardAdService.cs

    Player/
      PlayerData.cs
      Inventory.cs
      PlayerStats.cs

    Config/
      GameConfig.cs
      EconomyConfig.cs
      AiConfig.cs

    Tests/
      EditMode/
      PlayMode/

  Prefabs/
    Board/
    Pieces/
    UI/

  Scenes/
    Bootstrap.unity
    MainMenu.unity
    Lobby.unity
    Game.unity

  Resources/
    PieceSkins/
    BoardThemes/

  ScriptableObjects/
    Skins/
    Chests/
    Bots/
```

## 3. Nguyen tac phan lop

- `Core` chua model va luat co, khong duoc phu thuoc UI
- `Game` chua phan hien thi va dieu khien tran dau
- `Multiplayer` chua socket, serializer, room session
- `AI` dung `Core` de tim nuoc, khong thao tac truc tiep voi UI
- `UI` chi hien thi va gui lenh cho layer ben duoi

## 4. Cac file quan trong nen co

- `BoardState.cs`: mo hinh trang thai ban co dung chung
- `MoveData.cs`: mo hinh nuoc di
- `MoveValidator.cs`: check hop le nuoc di
- `GameStateService.cs`: apply move va tinh game status
- `MessageSerializer.cs`: quy ve dung mot format event cho socket
- `RoomSessionController.cs`: xu ly reconnect, state sync, timeout local display

## 5. Toi uu cho phat trien

- Tach `Model` va `View` de giam bug dong bo
- Khong de `MonoBehaviour` chua logic luat co
- Cac config economy, AI nen dua vao `ScriptableObject`
- Them `Tests/EditMode` cho move validation va AI evaluation

## 6. Toi uu cho he thong

- Co the chia `Core` thanh assembly rieng de tai su dung
- Giam coupling giua `UI` va `SocketClient`
- Ho tro mock `NetworkManager` de test offline
- De san cho viec replay va spectator sau nay
